// server/controllers/importAnnexureController.js
const { google } = require('googleapis');
const { OAuth2Client } = require('google-auth-library');
const sequelize = require('../config/connection');
const { Op, QueryTypes } = require('sequelize');
const Annexure = require('../models/Annexure');
const { Op: SequelizeOp } = require('sequelize');
async function findUserRowWithRefreshToken() {
  const sql = `SELECT refresh_token FROM app.users WHERE email = :email AND refresh_token IS NOT NULL ORDER BY id DESC LIMIT 1`;
  const replacements = { email: "jofrey.joseph@flame.edu.in" };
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
async function importAnnexureData() {
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
    return { success: false, message: "Missing GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET in env" };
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
      spreadsheetId: '1xEXmdzQXYjnxtqgs8hmmcw6o_RNZWdaKkh3w8FUSINI',
      range: "Annexure!A:Z",
    });
    values = result.data.values;
  } catch (e) {
    return { success: false, message: `Failed to fetch sheet data: ${e.message}` };
  }
  if (!values || values.length === 0) {
    return { success: false, message: "No data found in the sheet" };
  }
  const headers = values[0].map(h => h.trim());
  const headerMap = {};
  headers.forEach((h, i) => headerMap[h] = i);
  const columnMapping = {
    academic_year: "Academic Year",
    batch: "Batch",
    semester: "SemTerm",
    course_code: "Course Code",
    course_title: "Course Description",
    credits: "Credits",
    year: "Year",
    attribute: "Attribute",
    category: "Category",
    short_name: "ShortName",
    department: "Department",
    area: "Area",
    capacity: "Capacity",
    course_type: "Course Type",
    sessions: "Sessions"
  };
  const missingColumns = Object.values(columnMapping).filter(c => headerMap[c] === undefined);
  if (missingColumns.length > 0) {
    return { success: false, message: `The following required columns are missing: ${missingColumns.join(', ')}.` };
  }
  const dataRows = values.slice(1);
  if (dataRows.length === 0) {
    return { success: false, message: "No records found in the sheet to import" };
  }
  const upsertDataList = [];
  try {
    // Prepare data outside transaction
    dataRows.forEach((row, idx) => {
      // Skip completely empty rows
      if (!row || row.length === 0 || !row.some(cell => cell && typeof cell === 'string' && cell.trim())) return;
      const rowDict = {};
      Object.keys(columnMapping).forEach(key => {
        const sheetColName = columnMapping[key];
        const colIdx = headerMap[sheetColName];
        const val = row[colIdx];
        if (val === undefined || val === null) {
          rowDict[key] = null;
        } else {
          const trimmed = val.toString().trim();
          rowDict[key] = trimmed === '' ? null : trimmed;
        }
      });

      // Generate Code: acp00000001
      const codeNum = idx + 1;
      const code = `acp${codeNum.toString().padStart(8, '0')}`;

      // Robust safeInt: handles '', null, undefined, non-numbers -> 0 or null
      const safeInt = (val, required = false) => {
        if (val === null || val === undefined || val === '') return required ? 0 : null;
        const parsed = parseInt(val.toString().trim(), 10);
        return isNaN(parsed) ? (required ? 0 : null) : parsed;
      };

      const rowData = {
        code,
        academic_year: rowDict.academic_year || '',
        batch: rowDict.batch || '',
        semester: rowDict.semester || '',
        course_code: rowDict.course_code || '',
        course_title: rowDict.course_title || '',
        credits: rowDict.credits || '',
        capacity: safeInt(rowDict.capacity, true), // Required per table
        year: rowDict.year || '',
        attribute: rowDict.attribute,
        category: rowDict.category,
        short_name: rowDict.short_name,
        department: rowDict.department || '',
        area: rowDict.area || '',
        course_type: rowDict.course_type,
        sessions: safeInt(rowDict.sessions, false), // Nullable per table
      };

      // Final verification to prevent "" in integer columns
      if (rowData.capacity === '') rowData.capacity = 0;
      if (rowData.sessions === '') rowData.sessions = null;

      if (idx < 5 || idx === dataRows.length - 1) {
        console.log(`[ImportAnnexure] Row ${idx + 1} finalized:`, JSON.stringify(rowData));
      }
      upsertDataList.push(rowData);
    });
    console.log(`[ImportAnnexure] Prepared ${upsertDataList.length} rows. Verifying integrity...`);
    const badRowIdx = upsertDataList.findIndex(r => r.capacity === '' || r.sessions === '');
    if (badRowIdx !== -1) {
      console.error(`[ImportAnnexure] CRITICAL: Found empty string in numeric column at index ${badRowIdx}:`, JSON.stringify(upsertDataList[badRowIdx]));
    }

    const transactionResult = await sequelize.transaction(async (t) => {
      // Clear existing records as we are generating codes from scratch to maintain sync
      await Annexure.destroy({ where: {}, transaction: t });
      // Bulk create since we cleared the table
      await Annexure.bulkCreate(upsertDataList, {
        transaction: t,
        validate: true // Enables per-row validation
      });
      return { success: true, message: `Successfully imported ${upsertDataList.length} records.` };
    });
    return transactionResult;
  } catch (e) {
    console.error('[ImportAnnexure] Import failed:', e.message);
    if (e.errors) {
      e.errors.forEach(err => console.error(` - ${err.message} at ${err.path} with value: "${err.value}"`));
    }
    // Deep dive into which row might be causing the DB error if it's a native PG error
    if (e.original && e.original.detail) {
      console.error('[ImportAnnexure] DB Detail:', e.original.detail);
    }
    return { success: false, message: `Failed to sync data into DB: ${e.message}` };
  }
}
module.exports = { importAnnexureData };