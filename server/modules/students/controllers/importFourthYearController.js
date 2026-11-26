// server/controllers/importFourthYearController.js
// Imports 4th Year Honours student records from Google Sheets into the PSQL
// app.fourth_year_student_data table.
//
// Sheet layout expected:  Student_Id | Student_name | Card_validity
// We ONLY read:           Student_Id  (integer)
//                         Card_validity (DD/MM/YYYY)
// Student_name is IGNORED — all student details are hydrated from MySQL StudentData.
//
// On every import the PSQL table is TRUNCATED first, then fully rewritten.

const { google } = require('googleapis');
const { OAuth2Client } = require('google-auth-library');
const sequelize = require('../../../config/connection');           // PSQL connection
const mysqlSequelize = require('../../../config/database');        // MySQL connection
const { QueryTypes, Op } = require('sequelize');
const FourthYearStudentData = require('../../../models/FourthYearStudentData');

// ─── Constants ────────────────────────────────────────────────────────────────
const SPREADSHEET_ID = '1xEXmdzQXYjnxtqgs8hmmcw6o_RNZWdaKkh3w8FUSINI';
const SHEET_NAME     = '4thYearIDCards';
const TOKEN_EMAIL    = 'sandeep.yadav@flame.edu.in';

// ─── Helper: fetch a refresh token from the PSQL users table ─────────────────
async function findUserRowWithRefreshToken() {
  const sql = `
    SELECT refresh_token
    FROM   app.users
    WHERE  email = :email
      AND  refresh_token IS NOT NULL
    ORDER  BY id DESC
    LIMIT  1
  `;
  try {
    const rows = await sequelize.query(sql, {
      replacements: { email: TOKEN_EMAIL },
      type: QueryTypes.SELECT,
    });
    if (!rows.length) {
      console.error('[4thYear Import] No refresh_token found for:', TOKEN_EMAIL);
      return null;
    }
    return rows[0];
  } catch (err) {
    console.error('[4thYear Import] Error fetching refresh_token:', err);
    return null;
  }
}

// ─── Helper: parse "DD/MM/YYYY" → "YYYY-MM-DD" string (returns null on failure) ───────────
function parseSheetDate(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  // Expected: DD/MM/YYYY
  const match = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!match) {
    console.warn(`[4thYear Import] Cannot parse date: "${trimmed}"`);
    return null;
  }
  const [, dd, mm, yyyy] = match;
  const formatted = `${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`;
  const d = new Date(formatted);
  return isNaN(d.getTime()) ? null : formatted;
}

// ─── Helper: format Date object/string → "YYYY-MM-DD" using local components ────────────────
function toLocalIsoDate(d) {
  if (!d) return null;
  const dateObj = (d instanceof Date) ? d : new Date(d);
  if (isNaN(dateObj.getTime())) return null;
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const day = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// ─── Main export ──────────────────────────────────────────────────────────────
async function importFourthYearData() {
  // 1. Env check
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
    return { success: false, message: 'Missing GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET in env' };
  }

  // 2. Fetch refresh token
  const userRow = await findUserRowWithRefreshToken();
  if (!userRow?.refresh_token) {
    return { success: false, message: 'No valid refresh_token found in DB' };
  }

  // 3. Build OAuth2 client
  const oAuth2Client = new OAuth2Client(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
  );
  oAuth2Client.setCredentials({ refresh_token: userRow.refresh_token });
  try {
    await oAuth2Client.getAccessToken();
  } catch (e) {
    return { success: false, message: `Failed to refresh Google credentials: ${e.message}` };
  }

  // 4. Fetch sheet data
  const sheets = google.sheets({ version: 'v4', auth: oAuth2Client });
  let values;
  try {
    const result = await sheets.spreadsheets.values.get({
      spreadsheetId: SPREADSHEET_ID,
      range: `${SHEET_NAME}!A:Z`,
    });
    values = result.data.values;
  } catch (e) {
    return { success: false, message: `Failed to fetch sheet "${SHEET_NAME}": ${e.message}` };
  }

  if (!values || values.length < 2) {
    return { success: false, message: `Sheet "${SHEET_NAME}" is empty or has no data rows` };
  }

  // 5. Parse headers — we care about Student_Id and Card_validity
  const headers = values[0].map(h => h.trim());
  const idxStudentId  = headers.indexOf('Student_Id');
  const idxValidity   = headers.indexOf('Card_validity');

  if (idxStudentId === -1) {
    return { success: false, message: 'Column "Student_Id" not found in sheet headers' };
  }
  if (idxValidity === -1) {
    return { success: false, message: 'Column "Card_validity" not found in sheet headers' };
  }

  // 6. Extract (studentId, validity) pairs — skip blank / invalid rows
  const dataRows = values.slice(1);
  const sheetRecords = [];
  for (const [rowIdx, row] of dataRows.entries()) {
    const rawId       = (row[idxStudentId]  || '').toString().trim();
    const rawValidity = (row[idxValidity]   || '').toString().trim();

    if (!rawId) continue; // skip completely blank rows

    const studentId = parseInt(rawId, 10);
    if (isNaN(studentId)) {
      console.warn(`[4thYear Import] Row ${rowIdx + 2}: invalid Student_Id "${rawId}" — skipped`);
      continue;
    }

    const validity = parseSheetDate(rawValidity);
    if (!validity) {
      console.warn(`[4thYear Import] Row ${rowIdx + 2}: invalid Card_validity "${rawValidity}" for ID ${studentId} — skipped`);
      continue;
    }

    sheetRecords.push({ studentId, validity });
  }

  if (!sheetRecords.length) {
    return { success: false, message: 'No valid records found in the sheet' };
  }

  const studentIds = sheetRecords.map(r => r.studentId);

  // 7. Hydrate from MySQL StudentData — fetch all matching rows in one query
  let mysqlStudents = [];
  try {
    const StudentData = require('../../../models/StudentData');
    mysqlStudents = await StudentData.findAll({
      attributes: [
        'StudentCvueNo', 'StudentName', 'Photo', 'BloodGroup',
        'Gender', 'Batch', 'DOB', 'EmailID', 'ContactNo',
      ],
      where: { StudentCvueNo: { [Op.in]: studentIds } },
      raw: true,
    });
  } catch (err) {
    return { success: false, message: `Failed to hydrate from MySQL StudentData: ${err.message}` };
  }

  // Build a lookup map for fast access
  const mysqlMap = new Map(mysqlStudents.map(s => [s.StudentCvueNo, s]));

  // 8. Merge sheet records with MySQL data
  const mergedRecords = [];
  for (const { studentId, validity } of sheetRecords) {
    const mysql = mysqlMap.get(studentId);
    if (!mysql) {
      console.warn(`[4thYear Import] StudentCvueNo ${studentId} not found in MySQL StudentData — skipped`);
      continue;
    }
    mergedRecords.push({
      StudentCvueNo : studentId,
      StudentName   : mysql.StudentName   || null,
      Photo         : mysql.Photo         || null,
      BloodGroup    : mysql.BloodGroup    || null,
      Gender        : mysql.Gender        || null,
      Batch         : mysql.Batch         || null,
      DOB           : toLocalIsoDate(mysql.DOB),
      EmailID       : mysql.EmailID       || null,
      ContactNo     : mysql.ContactNo ? String(mysql.ContactNo) : null,
      Validity      : validity,   // ← comes from sheet, NOT MySQL
    });
  }

  if (!mergedRecords.length) {
    return {
      success: false,
      message: `None of the ${sheetRecords.length} sheet IDs matched any record in MySQL StudentData`,
    };
  }

  // 9. PSQL transaction: TRUNCATE then bulk insert
  try {
    await sequelize.transaction(async (t) => {
      // Always start fresh
      await sequelize.query(
        'TRUNCATE TABLE app.fourth_year_student_data RESTART IDENTITY CASCADE',
        { transaction: t },
      );
      console.log('[4thYear Import] Table truncated.');

      await FourthYearStudentData.bulkCreate(mergedRecords, {
        transaction: t,
        validate: true,
      });
      console.log(`[4thYear Import] Inserted ${mergedRecords.length} records.`);
    });

    return {
      success : true,
      message : `Successfully imported ${mergedRecords.length} 4th Year student records.`,
      count   : mergedRecords.length,
    };
  } catch (err) {
    console.error('[4thYear Import] Transaction failed:', err.message);
    return { success: false, message: `DB transaction failed: ${err.message}` };
  }
}

module.exports = { importFourthYearData };
