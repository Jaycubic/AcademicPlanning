// server/service/planning/electives/electiveSheetReader.js
'use strict';

const { google } = require('googleapis');
const { OAuth2Client } = require('google-auth-library');
const sequelize = require('../../../config/connection');
const { QueryTypes } = require('sequelize');

const SPREADSHEET_ID = '1xEXmdzQXYjnxtqgs8hmmcw6o_RNZWdaKkh3w8FUSINI';
const RANGE = 'ElectivesSelection!A:Z';

const REQUIRED_HEADERS = [
  'Student Id',
  'Batch',
  'Elective Choosen',
  'Credits',
  'Academic Year',
  'Semester',
  'Year',
];

const HEADER_MAP = {
  'Student Id': 'student_id',
  'Student ID': 'student_id',
  'student_id': 'student_id',
  'Batch': 'batch',
  'batch': 'batch',
  'Elective Choosen': 'course_code',
  'Elective Chosen': 'course_code',
  'elective_choosen': 'course_code',
  'Credits': 'credits',
  'credits': 'credits',
  'Academic Year': 'academic_year',
  'academic_year': 'academic_year',
  'Semester': 'semester',
  'semester': 'semester',
  'Year': 'year',
  'year': 'year',
};

async function findUserRowWithRefreshToken() {
  const email = process.env.GOOGLE_IMPORT_USER_EMAIL || 'sandeep.yadav@flame.edu.in';
  console.log(`[electiveSheetReader] Using refresh token from user: ${email}`);

  const sql = `SELECT refresh_token FROM app.users WHERE email = :email AND refresh_token IS NOT NULL ORDER BY id DESC LIMIT 1`;
  const replacements = { email };

  try {
    const rows = await sequelize.query(sql, { replacements, type: QueryTypes.SELECT });
    if (rows.length === 0) {
      console.error('[electiveSheetReader] No user found with refresh_token for email:', email);
      return null;
    }
    return rows[0];
  } catch (error) {
    console.error('[electiveSheetReader] Error querying for refresh_token:', error);
    return null;
  }
}

async function readElectiveSheet() {
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
    const error = new Error('Missing GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET in environment');
    error.status = 500;
    throw error;
  }

  const userRow = await findUserRowWithRefreshToken();
  if (!userRow) {
    const error = new Error('No user row with refresh_token found in database');
    error.status = 500;
    throw error;
  }

  const refreshTok = userRow.refresh_token;
  if (!refreshTok) {
    const error = new Error('Found user row but refresh_token is NULL');
    error.status = 500;
    throw error;
  }

  const oAuth2Client = new OAuth2Client(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET);
  oAuth2Client.setCredentials({ refresh_token: refreshTok });

  try {
    await oAuth2Client.getAccessToken();
  } catch (e) {
    const error = new Error(`Failed to refresh credentials: ${e.message}`);
    error.status = 500;
    throw error;
  }

  const sheets = google.sheets({ version: 'v4', auth: oAuth2Client });
  let values;

  try {
    const result = await sheets.spreadsheets.values.get({
      spreadsheetId: SPREADSHEET_ID,
      range: RANGE,
    });
    values = result.data.values;
  } catch (e) {
    const error = new Error(`Failed to fetch sheet data: ${e.message}`);
    error.status = 500;
    throw error;
  }

  if (!values || values.length === 0) {
    const error = new Error('No data found in the sheet');
    error.status = 400;
    throw error;
  }

  // Parse headers (case-insensitive)
  const headers = values[0].map(h => h?.trim() || '');
  const headerMap = {};
  headers.forEach((h, i) => {
    const normalized = h.toLowerCase().replace(/\s+/g, ' ');
    headerMap[normalized] = i;
  });

  // Check for required headers
  const missingHeaders = [];
  REQUIRED_HEADERS.forEach(required => {
    const normalized = required.toLowerCase().replace(/\s+/g, ' ');
    if (headerMap[normalized] === undefined) {
      missingHeaders.push(required);
    }
  });

  if (missingHeaders.length > 0) {
    const error = new Error(`The following required columns are missing: ${missingHeaders.join(', ')}`);
    error.status = 400;
    error.missingHeaders = missingHeaders;
    throw error;
  }

  // Map data rows
  const dataRows = values.slice(1);
  if (dataRows.length === 0) {
    return [];
  }

  const mappedRows = [];
  dataRows.forEach((row, idx) => {
    if (!row || row.length === 0 || !row.some(cell => cell && typeof cell === 'string' && cell.trim())) {
      return; // Skip empty rows
    }

    const rowDict = {};
    Object.keys(HEADER_MAP).forEach(key => {
      const sheetColName = key;
      const normalized = sheetColName.toLowerCase().replace(/\s+/g, ' ');
      const colIdx = headerMap[normalized];
      const val = colIdx !== undefined ? row[colIdx] : undefined;
      rowDict[HEADER_MAP[key]] = (val === undefined || val === null) ? '' : val.toString().trim();
    });

    rowDict._rowNumber = idx + 2; // +2 because header is row 1
    mappedRows.push(rowDict);
  });

  return mappedRows;
}

module.exports = {
  readElectiveSheet,
  REQUIRED_HEADERS,
  HEADER_MAP,
};
