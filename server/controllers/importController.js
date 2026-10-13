// server/controllers/importController.js
const { google } = require('googleapis');
const { OAuth2Client } = require('google-auth-library');
const sequelize = require('../config/connection');
const { QueryTypes } = require('sequelize');
const StudentsMajorMinor = require('../models/StudentsMajorMinor');

async function findUserRowWithRefreshToken() {
  const sql = `SELECT refresh_token FROM app.users WHERE email = :email AND refresh_token IS NOT NULL ORDER BY id DESC LIMIT 1`;
  const replacements = { email: "sandeep.yadav@flame.edu.in" };
  try {
    const rows = await sequelize.query(sql, { replacements, type: QueryTypes.SELECT });
    if (rows.length === 0) {
      console.error('No user found with refresh_token for email:', replacements.email);
      return null;
    }
    return rows[0];
  } catch (error) {
    console.error('Error querying for refresh_token:', error);
    return null;
  }
}

function cleanString(val) {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  return s || null;
}

function cleanNullableField(val) {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  if (!s || ['na', 'n/a', '#n/a', 'null', 'none', '-', 'tbd'].includes(s.toLowerCase())) {
    return null;
  }
  return s;
}

function parseCgpa(val) {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  if (!s || ['na', 'n/a', '#n/a', 'null', 'none', '-', 'tbd'].includes(s.toLowerCase())) {
    return null;
  }
  const num = parseFloat(s.replace(',', '.'));
  return isNaN(num) ? null : Number(num.toFixed(2));
}

function isRowEmpty(row) {
  if (!Array.isArray(row) || row.length === 0) return true;
  return row.every(c => c === null || c === undefined || String(c).trim() === '');
}

async function importData() {
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
    return { success: false, message: "Missing GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET in env" };
  }
  if (!process.env.SHEET_ID) {
    return { success: false, message: "Missing SHEET_ID in env" };
  }

  const userRow = await findUserRowWithRefreshToken();
  if (!userRow) {
    return { success: false, message: "No user row with refresh_token found in DB" };
  }

  const refreshTok = userRow.refresh_token;
  if (!refreshTok) {
    return { success: false, message: "Found user row but refresh_token is NULL" };
  }

  const oAuth2Client = new OAuth2Client(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET);
  oAuth2Client.setCredentials({ refresh_token: refreshTok });

  try {
    await oAuth2Client.getAccessToken();
  } catch (e) {
    return { success: false, message: `Failed to refresh credentials: ${e.message}` };
  }

  const sheets = google.sheets({ version: 'v4', auth: oAuth2Client });
  let values;
  try {
    const result = await sheets.spreadsheets.values.get({
      spreadsheetId: process.env.SHEET_ID,
      range: "StudentMajorMinor!A:Z",
    });
    values = result.data.values;
  } catch (e) {
    return { success: false, message: `Failed to fetch sheet data: ${e.message}` };
  }

  if (!values || values.length === 0) {
    return { success: false, message: "No data found in the sheet" };
  }

  const rawHeaders = values[0];
  const headerIndexMap = new Map();
  rawHeaders.forEach((h, i) => {
    if (typeof h === 'string') {
      headerIndexMap.set(h.trim().toLowerCase(), i);
    }
  });

  const requiredColumns = ['student_id', 'student_name', 'email', 'major', 'minor', 'degree', 'batch'];
  const missingColumns = requiredColumns.filter(c => !headerIndexMap.has(c));
  if (missingColumns.length > 0) {
    return {
      success: false,
      message: `The following required columns are missing: ${missingColumns.join(', ')}. Please verify the sheet before proceeding with importing.`,
    };
  }

  const rawDataRows = values.slice(1);
  if (rawDataRows.length === 0) {
    return { success: false, message: "No records found in the sheet to import" };
  }

  const errors = [];
  const recordsToInsert = [];
  const seenStudentIds = new Map();

  rawDataRows.forEach((row, idx) => {
    const rowNum = idx + 2;
    if (isRowEmpty(row)) {
      return; // Skip completely empty row
    }

    const getVal = (col) => {
      const colIdx = headerIndexMap.get(col);
      return colIdx !== undefined ? row[colIdx] : undefined;
    };

    const student_id = cleanString(getVal('student_id'));
    const student_name = cleanString(getVal('student_name'));
    const email = cleanString(getVal('email'));
    const batch = cleanString(getVal('batch'));

    // Check required non-null fields
    if (!student_id) errors.push(`Row ${rowNum}: Column "student_id" cannot be null or empty.`);
    if (!student_name) errors.push(`Row ${rowNum}: Column "student_name" cannot be null or empty.`);
    if (!email) errors.push(`Row ${rowNum}: Column "email" cannot be null or empty.`);
    if (!batch) errors.push(`Row ${rowNum}: Column "batch" cannot be null or empty.`);

    // Check duplicate student_id
    if (student_id) {
      if (seenStudentIds.has(student_id)) {
        errors.push(`Row ${rowNum}: Duplicate student_id "${student_id}" (already defined at Row ${seenStudentIds.get(student_id)}). Student IDs must be unique.`);
      } else {
        seenStudentIds.set(student_id, rowNum);
      }
    }

    // Optional fields with cleaning
    const major = cleanNullableField(getVal('major'));
    const secondary_major = cleanNullableField(getVal('secondary_major'));
    const minor = cleanNullableField(getVal('minor'));
    const discipline = cleanNullableField(getVal('discipline'));
    const discipline_description = cleanNullableField(getVal('discipline_description'));
    const degree = cleanNullableField(getVal('degree'));
    const cgpa = parseCgpa(getVal('cgpa'));

    recordsToInsert.push({
      student_id,
      student_name,
      email,
      major,
      secondary_major,
      minor,
      discipline,
      discipline_description,
      cgpa,
      degree,
      batch,
    });
  });

  if (errors.length > 0) {
    const displayErrors = errors.slice(0, 25);
    const suffix = errors.length > 25 ? `\n...and ${errors.length - 25} more errors.` : '';
    return { success: false, message: displayErrors.join('\n') + suffix };
  }

  if (recordsToInsert.length === 0) {
    return { success: false, message: "No valid records found in the sheet to import." };
  }

  try {
    await sequelize.transaction(async (t) => {
      await sequelize.query("TRUNCATE TABLE app.studentsmajorminor RESTART IDENTITY CASCADE", { transaction: t });

      const chunkSize = 500;
      for (let i = 0; i < recordsToInsert.length; i += chunkSize) {
        const chunk = recordsToInsert.slice(i, i + chunkSize);
        await StudentsMajorMinor.bulkCreate(chunk, {
          transaction: t,
          validate: true,
        });
      }
    });

    return {
      success: true,
      message: `Successfully imported ${recordsToInsert.length} records after truncating the table.`,
    };
  } catch (e) {
    console.error('[importController.importData] Insert failed:', e);
    let errorDetail = e.message;
    if (e.errors && Array.isArray(e.errors) && e.errors.length > 0) {
      errorDetail = e.errors.map(err => {
        const field = err.path ? `Field "${err.path}"` : 'Validation';
        const val = err.value !== undefined ? ` (value: ${JSON.stringify(err.value)})` : '';
        return `${field}: ${err.message}${val}`;
      }).join('; ');
    } else if (e.original && e.original.message) {
      errorDetail = e.original.message;
    }
    return {
      success: false,
      message: `Failed to truncate or insert into DB: ${errorDetail}`,
    };
  }
}

module.exports = { importData };