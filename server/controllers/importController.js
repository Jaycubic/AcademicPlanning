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
          secondary_major: rowDict.secondary_major,
          minor: rowDict.minor,
          discipline: rowDict.discipline,
          discipline_description: rowDict.discipline_description,
          cgpa: rowDict.cgpa,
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