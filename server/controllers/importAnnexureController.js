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

  let upsertDataList; // Declare outside the transaction for catch block access
  try {
    const transactionResult = await sequelize.transaction(async (t) => {
      // Clear existing records as we are generating codes from scratch to maintain sync
      await Annexure.destroy({ where: {}, transaction: t });

      upsertDataList = [];
      dataRows.forEach((row, idx) => {
        // Skip completely empty rows
        if (!row || row.length === 0 || !row.some(cell => cell && typeof cell === 'string' && cell.trim())) return;

        const rowDict = {};
        Object.keys(columnMapping).forEach(key => {
          const sheetColName = columnMapping[key];
          const colIdx = headerMap[sheetColName];
          const val = row[colIdx];
          // Handle undefined/null as empty string
          if (val === undefined || val === null) {
            rowDict[key] = '';
          } else {
            const trimmed = val.toString().trim();
            rowDict[key] = trimmed;  // Set '' for empty/trimmed-empty; avoids nulls for NOT NULL fields
          }
        });

        // Generate Code: acp00000001
        const codeNum = idx + 1;
        const code = `acp${codeNum.toString().padStart(8, '0')}`;

        // Robust safeInt: handles '', null, undefined, non-numbers -> 0
        const safeInt = (val) => {
          if (val === null || val === undefined || val === '') return 0;
          const parsed = parseInt(val.toString().trim(), 10);
          return isNaN(parsed) ? 0 : parsed;
        };

        const rowData = {
          code,
          academic_year: rowDict.academic_year,
          batch: rowDict.batch,
          semester: rowDict.semester,
          course_code: rowDict.course_code,
          course_title: rowDict.course_title,
          credits: rowDict.credits,
          capacity: safeInt(rowDict.capacity),
          year: rowDict.year,
          attribute: rowDict.attribute,
          category: rowDict.category,
          short_name: rowDict.short_name,
          department: rowDict.department,
          area: rowDict.area,
          course_type: rowDict.course_type,
          sessions: safeInt(rowDict.sessions),
        };

        if (idx < 5 || idx === dataRows.length - 1) console.log(`[ImportAnnexure] Row ${idx + 1} prepared:`, JSON.stringify(rowData));
        upsertDataList.push(rowData);
      });

      console.log(`[ImportAnnexure] Prepared ${upsertDataList.length} rows for bulk insert.`);
      // Bulk create with validation enabled (catches model issues early)
      await Annexure.bulkCreate(upsertDataList, { 
        transaction: t,
        validate: true  // Enables per-row validation
      });

      return { success: true, message: `Successfully imported ${upsertDataList.length} records.` };
    });
    return transactionResult;
  } catch (e) {
    // Enhanced logging for debugging: find the likely bad row
    if (upsertDataList && upsertDataList.length > 0) {
      const badRow = upsertDataList.find(r => 
        (typeof r.capacity !== 'number' || isNaN(r.capacity)) || 
        (r.sessions !== undefined && typeof r.sessions !== 'number' || isNaN(r.sessions))
      );
      if (badRow) {
        console.error('[ImportAnnexure] Bad row detected:', JSON.stringify(badRow));
      }
    }
    return { success: false, message: `Failed to sync data into DB: ${e.message}` };
  }
}

module.exports = { importAnnexureData };