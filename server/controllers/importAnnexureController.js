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
      spreadsheetId: '1YDNd1Iuc9ZoqqnDPd1sB-aOsemdn90E3n2mqyP5nV2E', // Hardcoded SHEET ID
      range: "Annexure!A:Z", // Hardcoded sheet name
    });
    values = result.data.values;
  } catch (e) {
    return { success: false, message: `Failed to fetch sheet data: ${e.message}` };
  }

  if (!values || values.length === 0) {
    return { success: false, message: "No data found in the sheet" };
  }

  const headers = values[0];
  const requiredColumns = new Set(['code', 'academic_year', 'batch', 'semester', 'course_code', 'course_title', 'credits', 'capacity', 'department', 'area']);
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
  const requiredFields = new Set(['code', 'academic_year', 'batch', 'semester', 'course_code', 'course_title', 'credits', 'capacity', 'department', 'area']);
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
      // Fetch existing records' codes
      const existingRecords = await Annexure.findAll({
        attributes: ['code'],
        where: { code: { [SequelizeOp.ne]: null } },
        raw: true,
        transaction: t,
      });
      const dbCodes = new Set(existingRecords.map(r => r.code));
      const wasEmpty = dbCodes.size === 0;

      const sheetCodes = new Set();
      const upsertDataList = [];
      dataRows.forEach((row) => {
        const rowDict = {};
        headers.forEach((h, i) => rowDict[h] = row[i] || null);
        const code = rowDict.code;
        if (!code) return; // Already validated, but safety
        sheetCodes.add(code);
        const upsertData = {
          code,
          academic_year: rowDict.academic_year,
          batch: rowDict.batch,
          semester: rowDict.semester,
          course_code: rowDict.course_code,
          course_title: rowDict.course_title,
          credits: rowDict.credits,
          capacity: rowDict.capacity,
          year: rowDict.year || null,
          attribute: rowDict.attribute || null,
          category: rowDict.category || null,
          short_name: rowDict.short_name || null,
          department: rowDict.department,
          area: rowDict.area,
        };
        upsertDataList.push(upsertData);
      });

      let appended = 0;
      let updated = 0;
      let removed = 0;

      // Remove records in DB but not in sheet
      const toRemoveCodes = Array.from(dbCodes).filter(c => !sheetCodes.has(c));
      if (toRemoveCodes.length > 0) {
        removed = await Annexure.destroy({
          where: { code: { [SequelizeOp.in]: toRemoveCodes } },
          transaction: t,
        });
      }

      // Upsert each row
      for (const upsertData of upsertDataList) {
        try {
          const [instance, created] = await Annexure.upsert(upsertData, { transaction: t });
          if (created) {
            appended++;
          } else {
            updated++;
          }
        } catch (upsertError) {
          console.error('Upsert error:', upsertError);
          // Continue with others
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
  } catch (e) {
    return { success: false, message: `Failed to sync data into DB: ${e.message}` };
  }
}

module.exports = { importAnnexureData };