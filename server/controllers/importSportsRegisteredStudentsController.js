const { google } = require('googleapis');
const { OAuth2Client } = require('google-auth-library');
const sequelize = require('../config/connection');
const { Op, QueryTypes } = require('sequelize');
const SportsRegisteredStudents = require('../models/SportsRegisteredStudents');
const SportsCourseSetup = require('../models/SportsCourseSetup');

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

async function importSportsRegisteredStudentsData() {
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
      range: "StudentsCourseRecordTerm3!A:Z",
    });
    values = result.data.values;
  } catch (e) {
    return { success: false, message: `Failed to fetch sheet data: ${e.message}` };
  }
  if (!values || values.length === 0) {
    return { success: false, message: "No data found in the sheet" };
  }
  
  // Clean headers: Trim whitespace
  const headers = values[0].map(h => h.trim());
  const headerMap = {};
  headers.forEach((h, i) => headerMap[h] = i);

  // Mapping: Database Field -> Google Sheet Header
  const columnMapping = {
    sports_course: "Sport Course",
    stu_num: "Student Number",
    student_name: "Student Name",
    term: "Term",
    coach_name: "Coach Name",
    add_drop_date: "Add & drop",
  };

  const missingColumns = Object.values(columnMapping).filter(c => headerMap[c] === undefined);
  if (missingColumns.length > 0) {
    return { success: false, message: `The following required columns are missing: ${missingColumns.join(', ')}.` };
  }

  const dataRows = values.slice(1);
  if (dataRows.length === 0) {
    return { success: false, message: "No records found in the sheet to import" };
  }

  let upsertDataList = [];
  try {
    dataRows.forEach((row, idx) => {
      // Skip completely empty rows
      if (!row || row.length === 0 || !row.some(cell => cell && typeof cell === 'string' && cell.trim())) return;

      const rowDict = {};
      Object.keys(columnMapping).forEach(key => {
        const sheetColName = columnMapping[key];
        const colIdx = headerMap[sheetColName];
        let val = row[colIdx];
        
        // Handle undefined/null as empty string or specific defaults
        if (val === undefined || val === null) {
            val = '';
        }
        rowDict[key] = val.toString().trim();
      });

      // Prepare row data
      // Note specific handling for types if necessary
      // Term is DECIMAL in model, but often passed as string in JSON/Sequelize, it's safer to ensure it's not empty if forced NOT NULL.
      // However if it's empty in sheet, what do we do? Model says allowNull: false for everything but add_drop_date.
      // We'll set defaults or validation will fail.

      const rowData = {
        sports_course: rowDict.sports_course,
        stu_num: rowDict.stu_num,
        student_name: rowDict.student_name,
        term: rowDict.term || 0, // Default to 0 if missing to avoid NOT NULL violation, though unlikely if sheet is good
        coach_name: rowDict.coach_name,
        add_drop_date: rowDict.add_drop_date || null, // Allow null
      };
      
      upsertDataList.push(rowData);
    });

    console.log(`[ImportSportsReg] Prepared ${upsertDataList.length} rows for insert.`);

    // Use Transaction
    const transactionResult = await sequelize.transaction(async (t) => {
      // 1. Clear existing records - Full Refresh Strategy
      await SportsRegisteredStudents.destroy({ where: {}, transaction: t });

      let successCount = 0;
      let errorCount = 0;
      const errors = [];
      const MAX_ERRORS = Math.floor(upsertDataList.length * 0.1) + 5; // Allow some slack

      for (const rowData of upsertDataList) {
        try {
          await SportsRegisteredStudents.create(rowData, { transaction: t });
          successCount++;
        } catch (rowError) {
          errorCount++;
          const errMsg = `Row student "${rowData.stu_num}": ${rowError.message}`;
          console.error(`[ImportSportsReg] ${errMsg}`);
          errors.push(errMsg);
          if (errorCount > MAX_ERRORS) {
            throw new Error(`Too many errors (${errorCount}); rolling back. First: ${errors[0]}`);
          }
        }
      }

      const total = successCount + errorCount;
      if (errorCount > 0) {
        return { success: false, message: `Partial import: ${successCount}/${total} imported. Errors: ${errors.slice(0, 3).join('; ')}` };
      }
      return { success: true, message: `Successfully imported ${successCount} records.` };
    });

    return transactionResult;

  } catch (e) {
    console.error('[ImportSportsReg] Transaction failed:', e.message, e.stack);
    return { success: false, message: `Failed to sync data: ${e.message}` };
  }
}


async function importSportsCourseSetupData() {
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
      range: "CourseScheduleTerm3!A:Z",
    });
    values = result.data.values;
  } catch (e) {
    return { success: false, message: `Failed to fetch sheet data for schedule: ${e.message}` };
  }
  if (!values || values.length === 0) {
    return { success: false, message: "No data found in the sheet" };
  }
  
  // Clean headers: Trim whitespace
  const headers = values[0].map(h => h.trim());
  const headerMap = {};
  headers.forEach((h, i) => headerMap[h] = i);

  // Mapping: Database Field -> Google Sheet Header
  const columnMapping = {
    sports_course: "Sport Course",
    day: "Day",
    date: "Date",
    time_slot: "TimeSlot",
    start_time: "Start Time",
    end_time: "End Time",
    term: "Term",
  };

  const missingColumns = Object.values(columnMapping).filter(c => headerMap[c] === undefined);
  if (missingColumns.length > 0) {
    return { success: false, message: `The following required columns are missing in schedule sheet: ${missingColumns.join(', ')}.` };
  }

  const dataRows = values.slice(1);
  if (dataRows.length === 0) {
    return { success: false, message: "No records found in the schedule sheet to import" };
  }

  let upsertDataList = [];
  try {
    dataRows.forEach((row, idx) => {
      // Skip completely empty rows
      if (!row || row.length === 0 || !row.some(cell => cell && typeof cell === 'string' && cell.trim())) return;

      const rowDict = {};
      Object.keys(columnMapping).forEach(key => {
        const sheetColName = columnMapping[key];
        const colIdx = headerMap[sheetColName];
        let val = row[colIdx];
        if (val === undefined || val === null) {
            val = '';
        }
        rowDict[key] = val.toString().trim();
      });

      // Simple safe converters
      const formatDate = (d) => {
          if (!d) return null;
          // User specified format: M/D/YYYY (e.g., 1/6/2026)
          // We need to convert it to YYYY-MM-DD for Postgres.
          
          const parts = d.split(/[-/]/);
          if (parts.length === 3) {
             const p0 = parts[0].padStart(2, '0');
             const p1 = parts[1].padStart(2, '0');
             const p2 = parts[2];

             // If Year is first (YYYY-MM-DD)
             if (p0.length === 4) {
                 return `${p0}-${p1}-${p2}`;
             }
             // If Year is last (M/D/YYYY or D/M/YYYY)
             // User explicitly said M/D/YYYY
             if (p2.length === 4) {
                 // p0 = Month, p1 = Day, p2 = Year
                 return `${p2}-${p0}-${p1}`; 
             }
          }
          return d; 
      };

      const rowData = {
        sports_course: rowDict.sports_course,
        day: rowDict.day,
        date: formatDate(rowDict.date),
        time_slot: rowDict.time_slot,
        start_time: rowDict.start_time,
        end_time: rowDict.end_time,
        term: rowDict.term || 0,
      };
      
      upsertDataList.push(rowData);
    });

    console.log(`[ImportSportsSchedule] Prepared ${upsertDataList.length} rows for insert.`);

    // Use Transaction
    const transactionResult = await sequelize.transaction(async (t) => {
      // 1. Clear existing records - Full Refresh Strategy
      await SportsCourseSetup.destroy({ where: {}, transaction: t });

      let successCount = 0;
      let errorCount = 0;
      const errors = [];
      const MAX_ERRORS = Math.floor(upsertDataList.length * 0.1) + 5; 

      for (const rowData of upsertDataList) {
        try {
          await SportsCourseSetup.create(rowData, { transaction: t });
          successCount++;
        } catch (rowError) {
          errorCount++;
          const errMsg = `Row course "${rowData.sports_course}": ${rowError.message}`;
          console.error(`[ImportSportsSchedule] ${errMsg}`);
          errors.push(errMsg);
          if (errorCount > MAX_ERRORS) {
            throw new Error(`Too many errors (${errorCount}); rolling back. First: ${errors[0]}`);
          }
        }
      }

      const total = successCount + errorCount;
      if (errorCount > 0) {
        return { success: false, message: `Partial schedule import: ${successCount}/${total} imported. Errors: ${errors.slice(0, 3).join('; ')}` };
      }
      return { success: true, message: `Successfully imported ${successCount} schedule records.` };
    });

    return transactionResult;

  } catch (e) {
    console.error('[ImportSportsSchedule] Transaction failed:', e.message, e.stack);
    return { success: false, message: `Failed to sync schedule data: ${e.message}` };
  }
}

module.exports = { importSportsRegisteredStudentsData, importSportsCourseSetupData };
