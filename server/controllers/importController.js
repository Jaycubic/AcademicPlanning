// server/controllers/importController.js
const { google } = require('googleapis');
const { OAuth2Client } = require('google-auth-library');
const sequelize = require('../config/connection');
const { QueryTypes } = require('sequelize');
const StudentsMajorMinor = require('../models/StudentsMajorMinor');

async function findUserRowWithRefreshToken() {
  let tableToTry = process.env.USER_TABLE || 'users';
  const tables = await sequelize.query("SELECT table_name FROM information_schema.tables WHERE table_schema = 'app' AND table_type = 'BASE TABLE'", { type: QueryTypes.SELECT });
  const foundTable = tables.find(t => t && t.table_name && t.table_name.toLowerCase() === tableToTry.toLowerCase());
  tableToTry = foundTable ? foundTable.table_name : null;

  if (!tableToTry) {
    // Fallback to search for table with refresh_token column
    for (const table of tables) {
      const columns = await sequelize.query(`SELECT column_name FROM information_schema.columns WHERE table_name = '${table.table_name}' AND table_schema = 'app'`, { type: QueryTypes.SELECT });
      const colNames = columns.map(c => c.column_name);
      if (['refresh_token', 'refreshToken', 'refreshtoken', 'refresh_tokens'].some(c => colNames.includes(c))) {
        tableToTry = table.table_name;
        break;
      }
    }
  }

  if (!tableToTry) return null;

  const columns = await sequelize.query(`SELECT column_name FROM information_schema.columns WHERE table_name = '${tableToTry}' AND table_schema = 'app'`, { type: QueryTypes.SELECT });
  const colNames = columns.map(c => c.column_name);

  const refreshCol = ['refresh_token', 'refreshToken', 'refreshtoken', 'refresh_tokens'].find(c => colNames.includes(c));
  if (!refreshCol) return null;

  const emailCol = process.env.USER_EMAIL_COL || ['email', 'Email', 'user_email'].find(c => colNames.includes(c)) || 'email';

  let sql = `SELECT "${refreshCol}" as refresh_token FROM app."${tableToTry}" WHERE "${refreshCol}" IS NOT NULL`;
  const replacements = {};
  if (process.env.GOOGLE_USER_EMAIL && colNames.includes(emailCol)) {
    sql += ` AND "${emailCol}" = :email`;
    replacements.email = process.env.GOOGLE_USER_EMAIL;
  }
  sql += ` ORDER BY "id" DESC LIMIT 1`;

  const rows = await sequelize.query(sql, { replacements, type: QueryTypes.SELECT });
  return rows[0];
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
      range: "Sheet1!A:Z",
    });
    values = result.data.values;
  } catch (e) {
    return { success: false, message: `Failed to fetch sheet data: ${e.message}` };
  }

  if (!values || values.length === 0) {
    return { success: false, message: "No data found in the sheet" };
  }

  const headers = values[0];
  const requiredColumns = new Set(['student_id', 'student_name', 'email', 'major', 'minor', 'degree', 'batch']);
  const existingColumns = new Set(headers);
  const missingColumns = [...requiredColumns].filter(c => !existingColumns.has(c));
  if (missingColumns.length > 0) {
    return { success: false, message: `The following required columns are missing: ${missingColumns.join(', ')}. Please verify the sheet before proceeding with importing.` };
  }

  const dataRows = values.slice(1);
  if (dataRows.length === 0) {
    return { success: false, message: "No records found in the sheet to import" };
  }

  const errors = [];
  const requiredFields = new Set(['student_id', 'student_name', 'email', 'batch']);
  dataRows.forEach((row, idx) => {
    const rowDict = {};
    headers.forEach((h, i) => rowDict[h] = row[i] || null);
    requiredFields.forEach(f => {
      if (!rowDict[f]) {
        errors.push(`Row ${idx + 2}: Column "${f}" cannot be null. Please check your records before importing.`);
      }
    });
  });

  if (errors.length > 0) {
    return { success: false, message: errors.join('\n') };
  }

  try {
    await sequelize.transaction(async (t) => {
      await sequelize.query("TRUNCATE TABLE app.studentsmajorminor RESTART IDENTITY", { transaction: t });
      for (const row of dataRows) {
        const rowDict = {};
        headers.forEach((h, i) => rowDict[h] = row[i] || null);
        await StudentsMajorMinor.create({
          student_id: rowDict.student_id,
          student_name: rowDict.student_name,
          email: rowDict.email,
          major: rowDict.major,
          minor: rowDict.minor,
          degree: rowDict.degree,
          batch: rowDict.batch,
        }, { transaction: t });
      }
    });
    return { success: true, message: `Successfully imported ${dataRows.length} records after truncating the table.` };
  } catch (e) {
    return { success: false, message: `Failed to truncate or insert into DB: ${e.message}` };
  }
}

module.exports = { importData };