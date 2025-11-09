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
      spreadsheetId: '1wdnI5tf4Ze2ehorGLZjuKzzzwnEX11DCw1lIax52xXY',
      range: "493514218!A:Z", // Use sheet ID (GID value without 'gid=') for reliable sheet reference
    });
    values = result.data.values;
  } catch (e) {
    return { success: false, message: `Failed to fetch sheet data: ${e.message}` };
  }

  if (!values || values.length === 0) {
    return { success: false, message: "No data found in the sheet" };
  }

  const headers = values[0];
  const requiredColumns = new Set(['area', 'course_code', 'transcript_course_name', 'level', 'active', 'course_id', 'credits_for_area']);
  const existingColumns = new Set(headers.map(h => {
    if (!h) return '';
    return h.trim().toLowerCase().replace(/\s+/g, '_');
  }));
  const missingColumns = [...requiredColumns].filter(c => !existingColumns.has(c));
  if (missingColumns.length > 0) {
    return { success: false, message: `The following required columns are missing: ${missingColumns.join(', ')}. Please verify the sheet before proceeding with importing.` };
  }

  const dataRows = values.slice(1);
  if (dataRows.length === 0) {
    return { success: false, message: "No records found in the sheet to import" };
  }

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
    return { success: false, message: errors.join('\n') };
  }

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

      let appended = 0;
      let updated = 0;
      let removed = 0;

      // Remove records in DB but not in sheet
      const toRemoveCourseIds = Array.from(dbCourseIds).filter(c => !sheetCourseIds.has(c));
      if (toRemoveCourseIds.length > 0) {
        removed = await CourseAreaMaster.destroy({
          where: { course_id: { [SequelizeOp.in]: toRemoveCourseIds } },
          transaction: t,
        });
      }

      // Upsert each row (uses unique course_id)
      for (const upsertData of upsertDataList) {
        const [instance, created] = await CourseAreaMaster.upsert(upsertData, { transaction: t });
        if (created) {
          appended++;
        } else {
          updated++;
        }
      }

      let message;
      if (wasEmpty) {
        message = `Successfully imported ${appended} records into an empty table.`;
      } else {
        message = `Sync completed: ${appended} rows appended, ${updated} rows updated, ${removed} rows removed.`;
      }
      return { success: true, message };
    });
    return transactionResult;
  } catch (e) {
    return { success: false, message: `Failed to sync data into DB: ${e.message}` };
  }
}

module.exports = { importCourseAreaMasterData };