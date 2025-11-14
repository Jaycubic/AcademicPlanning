// server/controllers/importStudentMasterController.js
const { google } = require('googleapis');
const { OAuth2Client } = require('google-auth-library');
const sequelize = require('../config/connection');
const { Op, QueryTypes } = require('sequelize');
const StudentMaster = require('../models/StudentMaster');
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

async function importStudentMasterData() {
  console.log('Starting importStudentMasterData...');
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
      spreadsheetId: '1xEXmdzQXYjnxtqgs8hmmcw6o_RNZWdaKkh3w8FUSINI',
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
    "StudentMaster!A:Z",
    "'StudentMaster'!A:Z",
    "gid=1912534452!A:Z",
    ...sheetInfo.map(s => `${s.title}!A:Z`), // Try all sheet names
  ];

  let fetchSuccess = false;
  for (const range of possibleRanges) {
    try {
      console.log(`Trying to fetch data with range: ${range}`);
      const result = await sheets.spreadsheets.values.get({
        spreadsheetId: '1xEXmdzQXYjnxtqgs8hmmcw6o_RNZWdaKkh3w8FUSINI',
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

  const requiredColumns = new Set(['first_name', 'last_name', 'email', 'cvue_studentno', 'student_batch']);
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
  const requiredFields = new Set(['first_name', 'last_name', 'email', 'cvue_studentno', 'student_batch']);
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
      // Fetch existing records' cvue_studentno
      const existingRecords = await StudentMaster.findAll({
        attributes: ['cvue_studentno'],
        where: { cvue_studentno: { [SequelizeOp.ne]: null } },
        raw: true,
        transaction: t,
      });
      const dbCvueStudentnos = new Set(existingRecords.map(r => r.cvue_studentno));
      console.log(`Existing cvue_studentno in DB: ${dbCvueStudentnos.size}`);
      const wasEmpty = dbCvueStudentnos.size === 0;

      const sheetCvueStudentnos = new Set();
      const upsertDataList = [];
      dataRows.forEach((row) => {
        const rowDict = {};
        headers.forEach((h, i) => {
          if (!h) return;
          const cleanHeader = h.trim().toLowerCase().replace(/\s+/g, '_');
          let value = row[i] || null;
          // Handle booleans
          if (cleanHeader === 'international_student' || cleanHeader === 'withdrawn') {
            value = value ? value.toString().toLowerCase() === 'true' : false;
          }
          // Handle date
          if (cleanHeader === 'withdraw_req_date' && value) {
            value = new Date(value).toISOString().split('T')[0]; // YYYY-MM-DD
          }
          rowDict[cleanHeader] = value;
        });
        const cvueStudentno = rowDict['cvue_studentno'];
        if (!cvueStudentno) return; // Already validated, but safety
        sheetCvueStudentnos.add(cvueStudentno);
        const upsertData = {
          salutation: rowDict['salutation'],
          first_name: rowDict['first_name'],
          last_name: rowDict['last_name'],
          contact_id: rowDict['contact_id'],
          email: rowDict['email'],
          mobile_number: rowDict['mobile_number'],
          cvue_studentno: cvueStudentno,
          program_version: rowDict['program_version'],
          residency_category: rowDict['residency_category'],
          contact_city: rowDict['contact_city'],
          religion: rowDict['religion'],
          international_student: rowDict['international_student'] || false,
          nationality: rowDict['nationality'],
          withdraw_req_date: rowDict['withdraw_req_date'],
          withdrawn_reason: rowDict['withdrawn_reason'],
          withdrawn_comment: rowDict['withdrawn_comment'],
          withdrawn: rowDict['withdrawn'] || false,
          gender: rowDict['gender'],
          contact_state: rowDict['contact_state'],
          residence_state: rowDict['residence_state'],
          student_batch: rowDict['student_batch'],
        };
        upsertDataList.push(upsertData);
      });

      console.log(`Sheet cvue_studentno: ${sheetCvueStudentnos.size}, Upsert data list: ${upsertDataList.length}`);

      let appended = 0;
      let updated = 0;
      let removed = 0;

      // Remove records in DB but not in sheet
      const toRemoveCvueStudentnos = Array.from(dbCvueStudentnos).filter(c => !sheetCvueStudentnos.has(c));
      console.log(`Records to remove: ${toRemoveCvueStudentnos.length}`);
      if (toRemoveCvueStudentnos.length > 0) {
        removed = await StudentMaster.destroy({
          where: { cvue_studentno: { [SequelizeOp.in]: toRemoveCvueStudentnos } },
          transaction: t,
        });
        console.log(`Removed ${removed} records`);
      }

      // Upsert each row (uses unique cvue_studentno)
      for (let i = 0; i < upsertDataList.length; i++) {
        const upsertData = upsertDataList[i];
        const [instance, created] = await StudentMaster.upsert(upsertData, { transaction: t });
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

module.exports = { importStudentMasterData };