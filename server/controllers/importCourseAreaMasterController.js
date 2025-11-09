// server/controllers/importCourseAreaMasterController.js
const { google } = require('googleapis');
const { OAuth2Client } = require('google-auth-library');
const sequelize = require('../config/connection');
const { Op, QueryTypes } = require('sequelize');
const CourseAreaMaster = require('../models/CourseAreaMaster');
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

async function importCourseAreaMasterData() {
  console.log('Starting importCourseAreaMasterData...');
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
    console.error('Missing GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET in env');
    return { success: false, message: "Missing GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET in env" };
  }

  const userRow = await findUserRowWithRefreshToken();
  if (!userRow) {
    console.error('No user row with refresh_token found');
    return { success: false, message: "No user row with refresh_token found in DB" };
  }

  const refreshTok = userRow.refresh_token;
  if (!refreshTok) {
    console.error('Found user row but refresh_token is NULL');
    return { success: false, message: "Found user row but refresh_token is NULL" };
  }

  console.log('Authenticating with Google...');
  const oAuth2Client = new OAuth2Client(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET);
  oAuth2Client.setCredentials({ refresh_token: refreshTok });

  try {
    const token = await oAuth2Client.getAccessToken();
    console.log('Access token obtained successfully');
  } catch (e) {
    console.error('Failed to refresh credentials:', e.message);
    return { success: false, message: `Failed to refresh credentials: ${e.message}` };
  }

  const sheets = google.sheets({ version: 'v4', auth: oAuth2Client });
  let values;
  let sheetInfo = null;

  // First, fetch spreadsheet metadata to log sheet names
  try {
    console.log('Fetching spreadsheet metadata...');
    const spreadsheetResponse = await sheets.spreadsheets.get({
      spreadsheetId: '1wdnI5tf4Ze2ehorGLZjuKzzzwnEX11DCw1lIax52xXY',
    });
    sheetInfo = spreadsheetResponse.data.sheets.map(s => ({
      title: s.properties.title,
      gid: s.properties.sheetId,
    }));
    console.log('Available sheets in spreadsheet:', JSON.stringify(sheetInfo, null, 2));
  } catch (e) {
    console.error('Failed to fetch spreadsheet metadata:', e.message);
    return { success: false, message: `Failed to access spreadsheet: ${e.message}` };
  }

  // Try multiple possible ranges
  const possibleRanges = [
    "CourseAreaMaster!A:Z",
    "'Course Area Master'!A:Z",
    "gid=493514218!A:Z",
    ...sheetInfo.map(s => `${s.title}!A:Z`), // Try all sheet names
  ];

  let fetchSuccess = false;
  for (const range of possibleRanges) {
    try {
      console.log(`Trying to fetch data with range: ${range}`);
      const result = await sheets.spreadsheets.values.get({
        spreadsheetId: '1wdnI5tf4Ze2ehorGLZjuKzzzwnEX11DCw1lIax52xXY',
        range: range,
      });
      values = result.data.values;
      console.log(`Successfully fetched data from range: ${range}. Rows: ${values ? values.length : 0}`);
      fetchSuccess = true;
      break;
    } catch (e) {
      console.error(`Failed to fetch with range ${range}:`, e.message);
      continue;
    }
  }

  if (!fetchSuccess) {
    console.error('All range attempts failed');
    return { success: false, message: `Failed to fetch sheet data with any range. Available sheets: ${JSON.stringify(sheetInfo)}` };
  }

  if (!values || values.length === 0) {
    console.log('No data found in the sheet');
    return { success: false, message: "No data found in the sheet" };
  }

  console.log('Processing headers...');
  const headers = values[0];
  console.log('Headers:', JSON.stringify(headers));

  const requiredColumns = new Set(['area', 'course_code', 'transcript_course_name', 'level', 'active', 'course_id', 'credits_for_area']);
  const existingColumns = new Set(headers.map(h => {
    if (!h) return '';
    return h.trim().toLowerCase().replace(/\s+/g, '_');
  }));
  console.log('Existing columns (normalized):', Array.from(existingColumns));
  const missingColumns = [...requiredColumns].filter(c => !existingColumns.has(c));
  if (missingColumns.length > 0) {
    console.error('Missing columns:', missingColumns);
    return { success: false, message: `The following required columns are missing: ${missingColumns.join(', ')}. Please verify the sheet before proceeding with importing.` };
  }

  const dataRows = values.slice(1);
  console.log(`Data rows count: ${dataRows.length}`);
  if (dataRows.length === 0) {
    return { success: false, message: "No records found in the sheet to import" };
  }

  console.log('Validating required fields...');
  const errors = [];
  const requiredFields = new Set(['area', 'course_code', 'transcript_course_name', 'level', 'active', 'course_id', 'credits_for_area']);
  dataRows.forEach((row, idx) => {
    const rowDict = {};
    headers.forEach((h, i) => {
      if (!h) return;
      const cleanHeader = h.trim().toLowerCase().replace(/\s+/g, '_');
      rowDict[cleanHeader] = row[i] || null;
    });
    requiredFields.forEach(f => {
      if (!rowDict[f]) {
        errors.push(`Row ${idx + 2}: Column "${f}" cannot be null. Please check your records before importing.`);
      }
    });
  });

  if (errors.length > 0) {
    console.error('Validation errors:', errors);
    return { success: false, message: errors.join('\n') };
  }

  console.log('Starting database transaction...');
  try {
    const transactionResult = await sequelize.transaction(async (t) => {
      // Fetch existing records' course_ids
      const existingRecords = await CourseAreaMaster.findAll({
        attributes: ['course_id'],
        where: { course_id: { [SequelizeOp.ne]: null } },
        raw: true,
        transaction: t,
      });
      const dbCourseIds = new Set(existingRecords.map(r => r.course_id));
      console.log(`Existing course_ids in DB: ${dbCourseIds.size}`);
      const wasEmpty = dbCourseIds.size === 0;

      const sheetCourseIds = new Set();
      const upsertDataList = [];
      dataRows.forEach((row) => {
        const rowDict = {};
        headers.forEach((h, i) => {
          if (!h) return;
          const cleanHeader = h.trim().toLowerCase().replace(/\s+/g, '_');
          rowDict[cleanHeader] = row[i] || null;
        });
        const courseId = rowDict['course_id'];
        if (!courseId) return; // Already validated, but safety
        sheetCourseIds.add(courseId);
        const upsertData = {
          area: rowDict['area'],
          course_code: rowDict['course_code'],
          transcript_course_name: rowDict['transcript_course_name'],
          level: rowDict['level'],
          active: rowDict['active'],
          course_id: courseId,
          credits_for_area: rowDict['credits_for_area'],
        };
        upsertDataList.push(upsertData);
      });

      console.log(`Sheet course_ids: ${sheetCourseIds.size}, Upsert data list: ${upsertDataList.length}`);

      let appended = 0;
      let updated = 0;
      let removed = 0;

      // Remove records in DB but not in sheet
      const toRemoveCourseIds = Array.from(dbCourseIds).filter(c => !sheetCourseIds.has(c));
      console.log(`Records to remove: ${toRemoveCourseIds.length}`);
      if (toRemoveCourseIds.length > 0) {
        removed = await CourseAreaMaster.destroy({
          where: { course_id: { [SequelizeOp.in]: toRemoveCourseIds } },
          transaction: t,
        });
        console.log(`Removed ${removed} records`);
      }

      // Upsert each row (uses unique course_id)
      for (let i = 0; i < upsertDataList.length; i++) {
        const upsertData = upsertDataList[i];
        const [instance, created] = await CourseAreaMaster.upsert(upsertData, { transaction: t });
        if (created) {
          appended++;
        } else {
          updated++;
        }
        if (i % 100 === 0) {
          console.log(`Processed ${i + 1}/${upsertDataList.length} rows`);
        }
      }

      let message;
      if (wasEmpty) {
        message = `Successfully imported ${appended} records into an empty table.`;
      } else {
        message = `Sync completed: ${appended} rows appended, ${updated} rows updated, ${removed} rows removed.`;
      }
      console.log('Transaction successful:', message);
      return { success: true, message };
    });
    return transactionResult;
  } catch (e) {
    console.error('Database transaction failed:', e);
    return { success: false, message: `Failed to sync data into DB: ${e.message}` };
  }
}

module.exports = { importCourseAreaMasterData };