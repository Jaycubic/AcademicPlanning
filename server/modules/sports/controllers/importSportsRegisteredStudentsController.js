// server/controllers/importSportsRegisteredStudentsController.js
const { google } = require('googleapis');
const { OAuth2Client } = require('google-auth-library');
const sequelize = require('../../../config/connection');
const { Op, QueryTypes } = require('sequelize');
const SportsRegisteredStudents = require('../../../models/SportsRegisteredStudents');
const SportsCourseSetup = require('../../../models/SportsCourseSetup');
const SportsAddDropStaging = require('../../../models/SportsAddDropStaging');
const { parseSportsTerm } = require('../../../utils/sportsTerm');
const { getDisqualifiedStudentKeysFromTracking, getStudentEligibilityDetailsFromTracking } = require('../../../service/sportsStudentEligibilityLookup');
const { studentNumberKey } = require('../../../utils/sportsStudentEligibility');
const { generateIneligibleReportText, formatTimestampForFilename } = require('../../../utils/sportsReportGenerator');
const StudentData = require('../../../models/StudentData');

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
      range: "StudentsCourseRecord!A:Z",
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
  const ineligibleRecords = [];
  let evaluatedRowsCount = 0;

  try {
    dataRows.forEach((row, idx) => {
      // Skip completely empty rows
      if (!row || row.length === 0 || !row.some(cell => cell !== undefined && cell !== null && String(cell).trim())) return;

      evaluatedRowsCount++;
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

      const sheetRowNumber = idx + 2;

      if (!rowDict.stu_num) {
        ineligibleRecords.push({
          sheet_row: sheetRowNumber,
          stu_num: 'N/A',
          student_name: rowDict.student_name || 'N/A',
          sports_course: rowDict.sports_course || 'N/A',
          coach_name: rowDict.coach_name || 'N/A',
          term: rowDict.term || 'N/A',
          reason: 'Missing Student Number in sheet row',
          code: 'MISSING_STUDENT_NUMBER',
        });
        return;
      }

      const term = parseSportsTerm(rowDict.term);
      if (term === null) {
        ineligibleRecords.push({
          sheet_row: sheetRowNumber,
          stu_num: rowDict.stu_num,
          student_name: rowDict.student_name,
          sports_course: rowDict.sports_course,
          coach_name: rowDict.coach_name,
          term: rowDict.term || 'blank',
          reason: `Invalid or missing Term: "${rowDict.term || 'blank'}" (must be a positive number)`,
          code: 'INVALID_TERM',
        });
        return;
      }

      const rowData = {
        sheet_row: sheetRowNumber,
        sports_course: rowDict.sports_course,
        stu_num: rowDict.stu_num,
        student_name: rowDict.student_name,
        term,
        coach_name: rowDict.coach_name,
        add_drop_date: rowDict.add_drop_date || null, // Allow null
      };

      upsertDataList.push(rowData);
    });

    const eligibilityMap = await getStudentEligibilityDetailsFromTracking(
      upsertDataList.map(row => row.stu_num)
    );

    const eligibleDataList = [];
    for (const row of upsertDataList) {
      const key = studentNumberKey(row.stu_num);
      const eligibility = eligibilityMap.get(key);
      if (eligibility && !eligibility.isEligible) {
        ineligibleRecords.push({
          sheet_row: row.sheet_row,
          stu_num: row.stu_num,
          student_name: row.student_name,
          sports_course: row.sports_course,
          coach_name: row.coach_name,
          term: row.term,
          reason: eligibility.reason,
          code: eligibility.code,
          status: eligibility.status,
        });
      } else {
        eligibleDataList.push(row);
      }
    }

    console.log(`[ImportSportsReg] Prepared ${eligibleDataList.length} eligible rows; excluded ${ineligibleRecords.length} ineligible rows.`);

    if (eligibleDataList.length === 0) {
      const reportText = generateIneligibleReportText({
        type: 'Sports Registered Students',
        totalEvaluated: evaluatedRowsCount,
        importedCount: 0,
        ineligibleRecords,
      });
      return {
        success: false,
        message: `No eligible student records found to import. Excluded ${ineligibleRecords.length} ineligible record(s).`,
        importedCount: 0,
        ineligibleCount: ineligibleRecords.length,
        ineligibleRecords,
        reportText,
        reportFileName: `sports_registered_students_ineligible_${formatTimestampForFilename()}.txt`,
      };
    }

    // Use Transaction
    const transactionResult = await sequelize.transaction(async (t) => {
      // 1. Clear existing records - Full Refresh Strategy
      await SportsRegisteredStudents.destroy({ where: {}, transaction: t });

      let successCount = 0;
      let errorCount = 0;
      const errors = [];
      const MAX_ERRORS = Math.floor(eligibleDataList.length * 0.1) + 5; // Allow some slack

      for (const rowData of eligibleDataList) {
        try {
          const { sheet_row, ...insertPayload } = rowData;
          await SportsRegisteredStudents.create(insertPayload, { transaction: t });
          successCount++;
        } catch (rowError) {
          errorCount++;
          const errMsg = `Row student "${rowData.stu_num}": ${rowError.message}`;
          console.error(`[ImportSportsReg] ${errMsg}`);
          errors.push(errMsg);
          ineligibleRecords.push({
            sheet_row: rowData.sheet_row,
            stu_num: rowData.stu_num,
            student_name: rowData.student_name,
            sports_course: rowData.sports_course,
            coach_name: rowData.coach_name,
            term: rowData.term,
            reason: `Database insert failed: ${rowError.message}`,
            code: 'DB_ERROR',
          });
          if (errorCount > MAX_ERRORS) {
            throw new Error(`Too many errors (${errorCount}); rolling back. First: ${errors[0]}`);
          }
        }
      }

      const total = successCount + errorCount;
      if (errorCount > 0) {
        const reportText = generateIneligibleReportText({
          type: 'Sports Registered Students',
          totalEvaluated: evaluatedRowsCount,
          importedCount: successCount,
          ineligibleRecords,
        });
        return {
          success: false,
          message: `Partial import: ${successCount}/${total} imported. Errors: ${errors.slice(0, 3).join('; ')}`,
          importedCount: successCount,
          ineligibleCount: ineligibleRecords.length,
          ineligibleRecords,
          reportText,
          reportFileName: `sports_registered_students_ineligible_${formatTimestampForFilename()}.txt`,
        };
      }

      const reportText = ineligibleRecords.length > 0 ? generateIneligibleReportText({
        type: 'Sports Registered Students',
        totalEvaluated: evaluatedRowsCount,
        importedCount: successCount,
        ineligibleRecords,
      }) : null;

      return {
        success: true,
        message: `Successfully imported ${successCount} records; excluded ${ineligibleRecords.length} ineligible student record(s).`,
        importedCount: successCount,
        ineligibleCount: ineligibleRecords.length,
        ineligibleRecords,
        reportText,
        reportFileName: ineligibleRecords.length > 0 ? `sports_registered_students_ineligible_${formatTimestampForFilename()}.txt` : null,
      };
    });

    return transactionResult;

  } catch (e) {
    console.error('[ImportSportsReg] Transaction failed:', e.message, e.stack);
    const reportText = ineligibleRecords.length > 0 ? generateIneligibleReportText({
      type: 'Sports Registered Students',
      totalEvaluated: evaluatedRowsCount,
      importedCount: 0,
      ineligibleRecords,
    }) : null;
    return {
      success: false,
      message: `Failed to sync data: ${e.message}`,
      importedCount: 0,
      ineligibleCount: ineligibleRecords.length,
      ineligibleRecords,
      reportText,
      reportFileName: ineligibleRecords.length > 0 ? `sports_registered_students_ineligible_${formatTimestampForFilename()}.txt` : null,
    };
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
      range: "CourseSchedule!A:Z",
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
  const invalidTermRows = [];
  try {
    dataRows.forEach((row, idx) => {
      // Skip completely empty rows
      if (!row || row.length === 0 || !row.some(cell => cell !== undefined && cell !== null && String(cell).trim())) return;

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

      const term = parseSportsTerm(rowDict.term);
      if (term === null) {
        invalidTermRows.push(idx + 2);
        return;
      }
      const rowData = {
        sports_course: rowDict.sports_course,
        day: rowDict.day,
        date: formatDate(rowDict.date),
        time_slot: rowDict.time_slot,
        start_time: rowDict.start_time,
        end_time: rowDict.end_time,
        term,
      };

      upsertDataList.push(rowData);
    });

    if (invalidTermRows.length > 0) {
      return { success: false, message: `Term is required and must be a positive number. Invalid schedule row(s): ${invalidTermRows.slice(0, 10).join(', ')}.` };
    }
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


async function importAddDropData() {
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
      range: "SportsAddDrop!A:Z",
    });
    values = result.data.values;
  } catch (e) {
    return { success: false, message: `Failed to fetch sheet data for Add/Drop: ${e.message}` };
  }
  if (!values || values.length === 0) {
    return { success: false, message: "No data found in the Add/Drop sheet" };
  }

  // Clean headers: Trim whitespace
  const headers = values[0].map(h => (h || '').toString().trim());
  const headerMap = {};
  headers.forEach((h, i) => {
    headerMap[h] = i;
    headerMap[h.toLowerCase()] = i;
    headerMap[h.toLowerCase().replace(/[^a-z0-9]/g, '')] = i;
  });

  // Allowed aliases for each column (all required)
  const columnAliases = {
    stu_num: ["Student Number", "Student Id", "Student_Number", "Roll No", "Roll Number", "Student No"],
    enrollment_status: ["Enrollment Status", "Enrollment_Status", "Status"],
    last_modified_date: ["Last Modified Date", "Last Modified", "Modified Date", "Date", "Last_Modified_Date"],
    sports_course: ["Sport Course", "Sports Course", "Course", "Sport", "Course Name"],
    term: ["Term", "Semester", "Sem"],
  };

  const resolvedIndices = {};
  const missingColumns = [];

  for (const [key, aliases] of Object.entries(columnAliases)) {
    let foundIdx = undefined;
    for (const alias of aliases) {
      const normalized = alias.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (headerMap[alias] !== undefined) {
        foundIdx = headerMap[alias];
        break;
      } else if (headerMap[alias.toLowerCase()] !== undefined) {
        foundIdx = headerMap[alias.toLowerCase()];
        break;
      } else if (headerMap[normalized] !== undefined) {
        foundIdx = headerMap[normalized];
        break;
      }
    }
    if (foundIdx === undefined) {
      missingColumns.push(aliases[0]);
    } else {
      resolvedIndices[key] = foundIdx;
    }
  }

  if (missingColumns.length > 0) {
    return {
      success: false,
      message: `The following required columns are missing in Add/Drop sheet: ${missingColumns.join(', ')}. Found sheet headers: [${headers.filter(Boolean).join(', ')}].`
    };
  }

  const dataRows = values.slice(1);
  if (dataRows.length === 0) {
    return { success: false, message: "No records found in the Add/Drop sheet to import" };
  }

  let upsertDataList = [];
  const stagingIneligibleRecords = [];
  let evaluatedRowsCount = 0;

  try {
    dataRows.forEach((row, idx) => {
      // Skip completely empty rows
      if (!row || row.length === 0 || !row.some(cell => cell !== undefined && cell !== null && String(cell).trim())) return;

      evaluatedRowsCount++;
      const rowDict = {};
      Object.keys(columnAliases).forEach(key => {
        const colIdx = resolvedIndices[key];
        let val = row[colIdx];
        if (val === undefined || val === null) {
          val = '';
        }
        rowDict[key] = val.toString().trim();
      });

      const sheetRowNumber = idx + 2;

      if (!rowDict.stu_num) {
        stagingIneligibleRecords.push({
          sheet_row: sheetRowNumber,
          stu_num: 'N/A',
          sports_course: rowDict.sports_course || 'N/A',
          enrollment_status: rowDict.enrollment_status || 'N/A',
          last_modified_date: rowDict.last_modified_date || 'N/A',
          term: rowDict.term || 'N/A',
          reason: 'Missing Student Number in Add/Drop sheet row',
          code: 'MISSING_STUDENT_NUMBER',
        });
        return;
      }

      const term = parseSportsTerm(rowDict.term);
      if (term === null && rowDict.term !== '') {
        stagingIneligibleRecords.push({
          sheet_row: sheetRowNumber,
          stu_num: rowDict.stu_num,
          sports_course: rowDict.sports_course,
          enrollment_status: rowDict.enrollment_status,
          last_modified_date: rowDict.last_modified_date,
          term: rowDict.term,
          reason: `Invalid Term: "${rowDict.term}" (must be a positive number if provided)`,
          code: 'INVALID_TERM',
        });
        return;
      }

      const rowData = {
        sheet_row: sheetRowNumber,
        stu_num: rowDict.stu_num,
        enrollment_status: rowDict.enrollment_status,
        last_modified_date: rowDict.last_modified_date,
        sports_course: rowDict.sports_course,
        term,
      };

      upsertDataList.push(rowData);
    });

    const eligibilityMap = await getStudentEligibilityDetailsFromTracking(
      upsertDataList.map(row => row.stu_num)
    );

    const eligibleDataList = [];
    for (const row of upsertDataList) {
      const key = studentNumberKey(row.stu_num);
      const eligibility = eligibilityMap.get(key);
      if (eligibility && !eligibility.isEligible) {
        stagingIneligibleRecords.push({
          sheet_row: row.sheet_row,
          stu_num: row.stu_num,
          sports_course: row.sports_course,
          enrollment_status: row.enrollment_status,
          last_modified_date: row.last_modified_date,
          term: row.term,
          reason: eligibility.reason,
          code: eligibility.code,
          status: eligibility.status,
        });
      } else {
        eligibleDataList.push(row);
      }
    }

    console.log(`[ImportAddDrop] Prepared ${eligibleDataList.length} eligible rows; excluded ${stagingIneligibleRecords.length} ineligible rows.`);

    // Ensure 'term' column exists on sports_add_drop_staging before bulk insert
    try {
      await sequelize.query('ALTER TABLE app.sports_add_drop_staging ADD COLUMN IF NOT EXISTS term NUMERIC;');
    } catch (_) {
      try {
        await sequelize.query('ALTER TABLE sports_add_drop_staging ADD COLUMN IF NOT EXISTS term NUMERIC;');
      } catch (alterErr) {
        console.warn('[ImportAddDrop] Could not auto-add term column:', alterErr.message);
      }
    }

    // Use Transaction to populate Staging
    await sequelize.transaction(async (t) => {
      // 1. Clear existing staging records
      await SportsAddDropStaging.destroy({ where: {}, transaction: t });

      // 2. Bulk Insert into Staging
      const stagingPayload = eligibleDataList.map(({ sheet_row, ...rest }) => rest);
      await SportsAddDropStaging.bulkCreate(stagingPayload, { transaction: t });
    });

    console.log('[ImportAddDrop] Staging populated successfully. Triggering logic processing...');

    const processResult = await processAddDropLogic();
    const allIneligibleRecords = [
      ...stagingIneligibleRecords,
      ...(processResult.ineligibleRecords || []),
    ];

    const reportText = allIneligibleRecords.length > 0 ? generateIneligibleReportText({
      type: 'Sports Add/Drop',
      totalEvaluated: evaluatedRowsCount,
      importedCount: (processResult.addedCount || 0) + (processResult.droppedCount || 0),
      addedCount: processResult.addedCount || 0,
      droppedCount: processResult.droppedCount || 0,
      ineligibleRecords: allIneligibleRecords,
    }) : null;

    const reportFileName = allIneligibleRecords.length > 0 ? `sports_add_drop_ineligible_${formatTimestampForFilename()}.txt` : null;

    if (processResult.success) {
      let finalMsg = processResult.message;
      if (allIneligibleRecords.length > 0) {
        finalMsg += ` Excluded/skipped ${allIneligibleRecords.length} ineligible/unresolved record(s).`;
      }
      return {
        ...processResult,
        message: finalMsg,
        addedCount: processResult.addedCount || 0,
        droppedCount: processResult.droppedCount || 0,
        ineligibleCount: allIneligibleRecords.length,
        ineligibleRecords: allIneligibleRecords,
        reportText,
        reportFileName,
      };
    } else {
      return {
        ...processResult,
        addedCount: processResult.addedCount || 0,
        droppedCount: processResult.droppedCount || 0,
        ineligibleCount: allIneligibleRecords.length,
        ineligibleRecords: allIneligibleRecords,
        reportText,
        reportFileName,
      };
    }

  } catch (e) {
    console.error('[ImportAddDrop] Failed:', e.message, e.stack);
    const allIneligibleRecords = [...stagingIneligibleRecords];
    const reportText = allIneligibleRecords.length > 0 ? generateIneligibleReportText({
      type: 'Sports Add/Drop',
      totalEvaluated: evaluatedRowsCount,
      importedCount: 0,
      ineligibleRecords: allIneligibleRecords,
    }) : null;
    return {
      success: false,
      message: `Failed to import Add/Drop data: ${e.message}`,
      addedCount: 0,
      droppedCount: 0,
      ineligibleCount: allIneligibleRecords.length,
      ineligibleRecords: allIneligibleRecords,
      reportText,
      reportFileName: allIneligibleRecords.length > 0 ? `sports_add_drop_ineligible_${formatTimestampForFilename()}.txt` : null,
    };
  }
}

async function processAddDropLogic() {
  console.log('[ProcessAddDrop] Starting intelligent processing...');

  // 1. Fetch all distinct students from staging
  // We process student by student as requested
  const distinctStudents = await SportsAddDropStaging.findAll({
    attributes: [[sequelize.fn('DISTINCT', sequelize.col('stu_num')), 'stu_num']],
    raw: true,
  });

  if (distinctStudents.length === 0) {
    return { success: true, message: "No students found in staging to process.", addedCount: 0, droppedCount: 0, processedCount: 0, ineligibleRecords: [] };
  }

  const studentsList = distinctStudents.map(s => s.stu_num);
  let processedCount = 0;
  let addedCount = 0;
  let droppedCount = 0;
  let errorCount = 0;
  const errors = [];
  const logicIneligibleRecords = [];

  // Helper date formatter: Input "Jan 03, 2026" or similar -> "03-01-2026"
  // Assuming "Last Modified Date" comes in "M/D/YYYY h:mm:ss A" or similar from Sheet. 
  // We need to parse robustly.
  // Helper date formatter: Input "Jan 03, 2026", "14/1/2026" (DD/MM/YYYY) etc. -> "DD-MM-YYYY"
  const formatToDDMMYYYY = (dateStr) => {
    if (!dateStr) return null;

    // Explicitly handle DD/MM/YYYY or D/M/YYYY
    if (dateStr.includes('/')) {
      const parts = dateStr.split('/');
      if (parts.length === 3) {
        const p0 = parseInt(parts[0], 10);
        const p1 = parseInt(parts[1], 10);
        const p2 = parseInt(parts[2], 10);

        // Basic check for validity
        if (!isNaN(p0) && !isNaN(p1) && !isNaN(p2)) {
          // User stated "IN THE EXCEL... IT IS FORMAT OF DD/MM/YYYY"
          // So parts[0] is Day, parts[1] is Month, parts[2] is Year
          const day = String(p0).padStart(2, '0');
          const month = String(p1).padStart(2, '0');
          const year = p2;
          return `${day}-${month}-${year}`;
        }
      }
    }

    // Fallback to standard parsing (ISO, locale strings with Month names, etc.)
    const dateObj = new Date(dateStr);
    if (isNaN(dateObj.getTime())) return null;
    const day = String(dateObj.getDate()).padStart(2, '0');
    const month = String(dateObj.getMonth() + 1).padStart(2, '0');
    const year = dateObj.getFullYear();
    return `${day}-${month}-${year}`;
  };

  // Helper to fetch coach name
  const getCoachForCourse = async (courseName, term) => {
    const where = { sports_course: courseName };
    if (term) where.term = term;
    let mapping = await SportsRegisteredStudents.findOne({
      where,
      attributes: ['coach_name'],
      raw: true,
    });
    if (!mapping && term) {
      mapping = await SportsRegisteredStudents.findOne({
        where: { sports_course: courseName },
        attributes: ['coach_name'],
        raw: true,
      });
    }
    return mapping ? mapping.coach_name : 'Unknown Coach';
  };

  // Helper to resolve term for student / course when term is omitted from Add/Drop sheet
  const resolveTermForStudent = async (stu_num, courseToAdd, currentActiveRecords) => {
    // 1. From current active records of the student
    if (currentActiveRecords && currentActiveRecords.length > 0) {
      const rec = currentActiveRecords.find(r => r.term && Number(r.term) > 0);
      if (rec) return Number(rec.term);
    }
    // 2. From student's past records in SportsRegisteredStudents
    const pastStudent = await SportsRegisteredStudents.findOne({
      where: { stu_num, term: { [Op.ne]: null } },
      order: [['id', 'DESC']],
    });
    if (pastStudent && pastStudent.term && Number(pastStudent.term) > 0) {
      return Number(pastStudent.term);
    }
    // 3. From course setup for the course being added
    if (courseToAdd) {
      const setup = await SportsCourseSetup.findOne({
        where: { sports_course: courseToAdd, term: { [Op.ne]: null } },
        order: [['id', 'DESC']],
      });
      if (setup && setup.term && Number(setup.term) > 0) {
        return Number(setup.term);
      }
    }
    // 4. From any latest record in SportsRegisteredStudents
    const latestStudent = await SportsRegisteredStudents.findOne({
      where: { term: { [Op.ne]: null } },
      order: [['id', 'DESC']],
    });
    if (latestStudent && latestStudent.term && Number(latestStudent.term) > 0) {
      return Number(latestStudent.term);
    }
    // 5. From any latest record in SportsCourseSetup
    const latestSetup = await SportsCourseSetup.findOne({
      where: { term: { [Op.ne]: null } },
      order: [['id', 'DESC']],
    });
    if (latestSetup && latestSetup.term && Number(latestSetup.term) > 0) {
      return Number(latestSetup.term);
    }
    // 6. Default fallback
    return 3;
  };


  try {
    // Process each student
    for (const stu_num of studentsList) {
      processedCount++;

      // Get all staging records for this student
      const stagingRecords = await SportsAddDropStaging.findAll({
        where: { stu_num },
        raw: true,
      });

      // Get current active enrollment in Main Table
      // Logic: A student is "in" a sport if they have a record with status 'ENROLLED' (based on date string suffix)
      // or effectively 'active' (not dropped).
      // The current existing logic uses `add_drop_date` string.
      // We look for any record for this student that does NOT contain "DROPPED".
      const currentActiveRecords = await SportsRegisteredStudents.findAll({
        where: {
          stu_num,
          [Op.or]: [
            { add_drop_date: { [Op.is]: null } },
            { add_drop_date: '' },
            { add_drop_date: { [Op.notLike]: '% - DROPPED' } }
          ]
        },
        raw: true
      });

      // Usually a student has 1 active sport, but let's handle array
      // For each staging record, check logic

      // Group staging by course? Or just iterate?
      // User says: "check if 240951 exist first in the SHEET... group together all records... check Enrollment Status"

      // Let's analyze the staging records for this student.
      // We are looking for "Withdrawn" and "Enrolled" events.

      // Filter for 'Withdrawn' in staging
      const withdrawnRecords = stagingRecords.filter(r => r.enrollment_status === 'Withdrawn');
      // Filter for 'Enrolled' in staging
      const enrolledRecords = stagingRecords.filter(r => r.enrollment_status === 'Enrolled');

      // Track which courses we've dropped in this run to avoid double-processing
      const droppedCoursesThisRun = new Set();

      // 1. Handle DROPS
      // "If find Sport course that matches with current sport that a student is in, and then check it's enrollment status if is 'Withdrawn'"
      for (const withdrawn of withdrawnRecords) {
        const courseToDrop = withdrawn.sports_course;
        const term = withdrawn.term !== null && withdrawn.term !== undefined ? Number(withdrawn.term) : null;
        // Does student have this active in DB?
        // Match course and term (if term was in sheet), or match course directly
        const activeRecord = currentActiveRecords.find(r =>
          r.sports_course === courseToDrop && (term === null || Number(r.term) === term)
        );

        if (activeRecord) {
          const resolvedTerm = Number(activeRecord.term);
          // Check if they are also "Enrolled" back into the SAME course in the staging (net zero)?
          const reEnrolledSameCourse = enrolledRecords.find(r =>
            r.sports_course === courseToDrop && (r.term === null || r.term === undefined || Number(r.term) === resolvedTerm)
          );
          if (reEnrolledSameCourse) {
            console.log(`[ProcessAddDrop] Student ${stu_num} withdrawn and re-enrolled in same course ${courseToDrop}. Skipping drop.`);
            continue;
          }

          // Proceed to DROP
          const dropDateStr = withdrawn.last_modified_date;
          const fmtDate = formatToDDMMYYYY(dropDateStr);
          if (!fmtDate) {
            const err = `Invalid date for drop: ${dropDateStr} (Student ${stu_num})`;
            console.error(`[ProcessAddDrop] ${err}`);
            errors.push(err);
            logicIneligibleRecords.push({
              stu_num,
              sports_course: courseToDrop,
              enrollment_status: 'Withdrawn',
              term,
              last_modified_date: dropDateStr,
              reason: `Invalid date format for drop: "${dropDateStr}" (expected DD/MM/YYYY or similar)`,
              code: 'INVALID_DATE',
            });
            continue;
          }
          const dropString = `${fmtDate} - DROPPED`;

          console.log(`[ProcessAddDrop] Processing DROP for student ${stu_num}, course ${courseToDrop}. New Value: "${dropString}"`);

          // Update DB - Fetch Instance first to be safe and use instance.save() or explicit update by ID
          try {
            // Fetch fresh instance to ensure we are updating existing row
            const recordToUpdate = await SportsRegisteredStudents.findByPk(activeRecord.id);

            if (recordToUpdate) {
              recordToUpdate.add_drop_date = dropString;
              await recordToUpdate.save();
              console.log(`[ProcessAddDrop] Successfully updated record ID ${activeRecord.id} with split ${dropString}`);
              droppedCount++;
              droppedCoursesThisRun.add(`${courseToDrop}||${resolvedTerm}`);
            } else {
              console.error(`[ProcessAddDrop] Record ID ${activeRecord.id} not found when trying to update DROP.`);
              errors.push(`Record ID ${activeRecord.id} for student ${stu_num} not found.`);
              logicIneligibleRecords.push({
                stu_num,
                sports_course: courseToDrop,
                enrollment_status: 'Withdrawn',
                term: resolvedTerm,
                reason: `Active enrollment record ID ${activeRecord.id} not found in database`,
                code: 'RECORD_NOT_FOUND',
              });
            }
          } catch (updErr) {
            console.error(`[ProcessAddDrop] Error updating DROP for student ${stu_num}: ${updErr.message}`);
            errors.push(`Error updating DROP for student ${stu_num}: ${updErr.message}`);
            logicIneligibleRecords.push({
              stu_num,
              sports_course: courseToDrop,
              enrollment_status: 'Withdrawn',
              term: resolvedTerm,
              reason: `Database error updating drop: ${updErr.message}`,
              code: 'DB_ERROR',
            });
          }
        } else {
          console.log(`[ProcessAddDrop] Staging says Withdraw ${courseToDrop} for ${stu_num}, but student not found active in that course. Active: ${JSON.stringify(currentActiveRecords.map(r => r.sports_course))}`);
          logicIneligibleRecords.push({
            stu_num,
            sports_course: courseToDrop,
            enrollment_status: 'Withdrawn',
            term,
            last_modified_date: withdrawn.last_modified_date,
            reason: `Student is not currently enrolled in course "${courseToDrop}" to withdraw`,
            code: 'NOT_ACTIVE_IN_COURSE',
          });
        }
      }

      // 2. Handle ADDS (and IMPLICIT DROPS)
      // "If 'Enrollment Status' is 'Enrolled' ... check corresponding 'Sport Course'"
      for (const enrolled of enrolledRecords) {
        const courseToAdd = enrolled.sports_course;
        let term = enrolled.term !== null && enrolled.term !== undefined ? Number(enrolled.term) : null;
        if (term === null) {
          term = await resolveTermForStudent(stu_num, courseToAdd, currentActiveRecords);
        }

        // Check if student is ALREADY active in this course in DB (and not dropping it effectively)
        // We re-check currentActiveRecords, but note that if we JUST dropped them above, they are still in 'currentActiveRecords' array in memory.

        // However, if we dropped them, we want to allow ADDing a different course.
        // If we dropped Course A, and they are adding Course A (re-enroll), we handled that in "reEnrolledSameCourse" check above (we skipped drop).
        // So here, if they are active in Course A, we skip add.

        const alreadyActive = currentActiveRecords.find(r =>
          r.sports_course === courseToAdd && Number(r.term) === term
        );
        if (alreadyActive) {
          // "LEAVE it AS it is"
          continue;
        }

        // IMPLICIT DROP CHECK
        // If the student is enrolling in a NEW course, check if they have OTHER active courses that weren't effectively dropped yet.
        // "I want in this case the ssytem to be intelligent and flag DROPPED sport the current sport... and then write a new record"

        // Find any active record that is NOT the course we are adding, and NOT in the 'droppedCoursesThisRun' set.
        const otherActiveRecords = currentActiveRecords.filter(r =>
          Number(r.term) === term &&
          r.sports_course !== courseToAdd &&
          !droppedCoursesThisRun.has(`${r.sports_course}||${term}`)
        );

        if (otherActiveRecords.length > 0) {
          // We found an old sport that needs to be implicitly dropped.
          // Usually there's only 1 active sport. We'll drop all found (just in case).
          for (const oldRecord of otherActiveRecords) {
            console.log(`[ProcessAddDrop] Implicit Drop triggered for Student ${stu_num}. Switching from ${oldRecord.sports_course} to ${courseToAdd}.`);

            // Use the DATE of the NEW enrollment for the drop date, since they are switching NOW.
            const addDateStr = enrolled.last_modified_date;
            const fmtDate = formatToDDMMYYYY(addDateStr);
            if (!fmtDate) {
              // Fallback or skip implicit drop? If we can't parse date, we might fail the ADD too later.
              // let's just log and continue, validation happens below for ADD too.
              console.warn(`[ProcessAddDrop] Could not parse date from enrollment ${addDateStr} for implicit drop.`);
              continue;
            }
            const dropString = `${fmtDate} - DROPPED`;

            try {
              const recordToUpdate = await SportsRegisteredStudents.findByPk(oldRecord.id);
              if (recordToUpdate) {
                recordToUpdate.add_drop_date = dropString;
                await recordToUpdate.save();
                console.log(`[ProcessAddDrop] Implicitly dropped ${oldRecord.sports_course} (ID: ${oldRecord.id})`);
                droppedCount++;
                droppedCoursesThisRun.add(`${oldRecord.sports_course}||${term}`);
              }
            } catch (impErr) {
              console.error(`[ProcessAddDrop] Error implicit dropping ${oldRecord.sports_course}: ${impErr.message}`);
              errors.push(`Implicit Drop Error: ${impErr.message}`);
            }
          }
        }


        // This is a NEW enrollment (or re-enrollment after drop, but if we processed drop above, this logic holds)
        // Wait, if they were "Withdrawn" then "Enrolled" in same sheet:
        // Logic above: If Withdrawn & Enrolled SAME course -> We skipped Drop. So we are still "Active" (alreadyActive found).
        // So we skip Add here too. Net zero. Correct.

        // What if they switched courses?
        // 1. Withdrawn Course A -> Processed Drop above (active record updated to DROPPED).
        // 2. Enrolled Course B -> alreadyActive (Course B) is false.
        // So we proceed to ADD.

        // IMPLICIT Drop handled above (if Withdrawn was missing).

        const coachName = await getCoachForCourse(courseToAdd, term);
        const addDateStr = enrolled.last_modified_date;
        const fmtDate = formatToDDMMYYYY(addDateStr);
        if (!fmtDate) {
          const err = `Invalid date for add: ${addDateStr} (Student ${stu_num})`;
          errors.push(err);
          logicIneligibleRecords.push({
            stu_num,
            sports_course: courseToAdd,
            enrollment_status: 'Enrolled',
            term,
            last_modified_date: addDateStr,
            reason: `Invalid date format for add: "${addDateStr}" (expected DD/MM/YYYY or similar)`,
            code: 'INVALID_DATE',
          });
          continue;
        }
        const addString = `${fmtDate} - ENROLLED`;

        // Fetch Student Name from existing DB records (e.g., any previous sports record).
        // Prefer active (non-DROPPED) records and exclude any already-corrupted 'Unknown Student' names.
        let studentName = null;
        const activeStudent = await SportsRegisteredStudents.findOne({
          where: {
            stu_num,
            student_name: { [Op.ne]: 'Unknown Student' },
            [Op.or]: [
              { add_drop_date: { [Op.is]: null } },
              { add_drop_date: '' },
              { add_drop_date: { [Op.notLike]: '% - DROPPED' } },
            ],
          },
        });
        if (activeStudent) {
          studentName = activeStudent.student_name;
        } else {
          // Fallback: any record for this student with a real name (even DROPPED ones)
          const anyStudent = await SportsRegisteredStudents.findOne({
            where: {
              stu_num,
              student_name: { [Op.ne]: 'Unknown Student' },
            },
          });
          if (anyStudent) {
            studentName = anyStudent.student_name;
          }
        }

        // Extra fallback: query StudentData tracking table for name
        if (!studentName) {
          try {
            const studentRow = await StudentData.findOne({
              attributes: ['StudentName'],
              where: { StudentCvueNo: Number(stu_num) },
              raw: true,
            });
            if (studentRow && studentRow.StudentName) {
              studentName = studentRow.StudentName.trim();
            }
          } catch (_) {}
        }

        if (!studentName) {
          const err = `Cannot determine student name for ${stu_num} when adding to ${courseToAdd}. Skipping.`;
          console.error(`[ProcessAddDrop] ${err}`);
          errors.push(err);
          logicIneligibleRecords.push({
            stu_num,
            sports_course: courseToAdd,
            enrollment_status: 'Enrolled',
            term,
            last_modified_date: addDateStr,
            reason: `Cannot determine student name for student number ${stu_num} (no student profile found in database)`,
            code: 'UNKNOWN_STUDENT_NAME',
          });
          continue;
        }

        // Guard against unique constraint (stu_num, sports_course, term):
        // A previously-dropped record for the same combo already exists → update it instead.
        try {
          const [newRec, created] = await SportsRegisteredStudents.findOrCreate({
            where: { stu_num, sports_course: courseToAdd, term },
            defaults: {
              student_name: studentName,
              coach_name: coachName,
              add_drop_date: addString,
            },
          });
          if (!created) {
            // Record already exists (possibly dropped before) — re-activate it.
            await newRec.update({ add_drop_date: addString, coach_name: coachName, student_name: studentName });
            console.log(`[ProcessAddDrop] Re-activated existing record for ${stu_num} in ${courseToAdd} (ID: ${newRec.id})`);
          }
          addedCount++;
        } catch (createErr) {
          console.error(`[ProcessAddDrop] Failed to add ${stu_num} to ${courseToAdd}: ${createErr.message}`);
          errors.push(`Add error for ${stu_num} (${courseToAdd}): ${createErr.message}`);
          logicIneligibleRecords.push({
            stu_num,
            student_name: studentName,
            sports_course: courseToAdd,
            enrollment_status: 'Enrolled',
            term,
            last_modified_date: addDateStr,
            reason: `Database error adding enrollment: ${createErr.message}`,
            code: 'DB_ERROR',
          });
        }
      }
    }

    console.log(`[ProcessAddDrop] Complete. Processed: ${processedCount}, Added: ${addedCount}, Dropped: ${droppedCount}, Errors: ${errors.length}`);
    return {
      success: true,
      message: `Add/Drop Processing Complete. Processed ${processedCount} students. Added: ${addedCount}, Dropped: ${droppedCount}. Errors: ${errors.length > 0 ? errors[0] : 'None'}.`,
      addedCount,
      droppedCount,
      processedCount,
      ineligibleRecords: logicIneligibleRecords,
    };

  } catch (error) {
    console.error('[ProcessAddDrop] Error:', error);
    return { success: false, message: `Logic Processing Failed: ${error.message}` };
  }
}

async function importRescheduledSportsData() {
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
      range: "RescheduledSportsData!A:Z",
    });
    values = result.data.values;
  } catch (e) {
    return { success: false, message: `Failed to fetch sheet data for rescheduled: ${e.message}` };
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
    return { success: false, message: `The following required columns are missing in rescheduled sheet: ${missingColumns.join(', ')}.` };
  }

  const dataRows = values.slice(1);
  if (dataRows.length === 0) {
    return { success: false, message: "No records found in the rescheduled sheet to import" };
  }

  let upsertDataList = [];
  const invalidTermRows = [];
  try {
    dataRows.forEach((row, idx) => {
      // Skip completely empty rows
      if (!row || row.length === 0 || !row.some(cell => cell !== undefined && cell !== null && String(cell).trim())) return;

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
        const parts = d.split(/[-/]/);
        if (parts.length === 3) {
          const p0 = parts[0].padStart(2, '0');
          const p1 = parts[1].padStart(2, '0');
          const p2 = parts[2];
          if (p0.length === 4) return `${p0}-${p1}-${p2}`;
          if (p2.length === 4) return `${p2}-${p0}-${p1}`;
        }
        return d;
      };

      const term = parseSportsTerm(rowDict.term);
      if (term === null) {
        invalidTermRows.push(idx + 2);
        return;
      }
      const rowData = {
        sports_course: rowDict.sports_course,
        day: rowDict.day,
        date: formatDate(rowDict.date),
        time_slot: rowDict.time_slot,
        start_time: rowDict.start_time,
        end_time: rowDict.end_time,
        term,
      };

      if (rowData.sports_course && rowData.date) {
        upsertDataList.push(rowData);
      }
    });

    if (invalidTermRows.length > 0) {
      return { success: false, message: `Term is required and must be a positive number. Invalid rescheduled row(s): ${invalidTermRows.slice(0, 10).join(', ')}.` };
    }
    console.log(`[ImportRescheduledSportsData] Prepared ${upsertDataList.length} rows for upsert.`);

    const transactionResult = await sequelize.transaction(async (t) => {
      let successCount = 0;
      let errorCount = 0;
      const errors = [];
      const MAX_ERRORS = Math.floor(upsertDataList.length * 0.1) + 5;

      for (const rowData of upsertDataList) {
        try {
          const existing = await SportsCourseSetup.findOne({
            where: {
              sports_course: rowData.sports_course,
              date: rowData.date
            },
            transaction: t
          });

          if (existing) {
            await existing.update(rowData, { transaction: t });
          } else {
            await SportsCourseSetup.create(rowData, { transaction: t });
          }
          successCount++;
        } catch (rowError) {
          errorCount++;
          const errMsg = `Row course "${rowData.sports_course}": ${rowError.message}`;
          console.error(`[ImportRescheduledSportsData] ${errMsg}`);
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
      return { success: true, message: `Successfully imported ${successCount} rescheduled records.` };
    });

    return transactionResult;

  } catch (e) {
    console.error('[ImportRescheduledSportsData] Transaction failed:', e.message, e.stack);
    return { success: false, message: `Failed to sync rescheduled data: ${e.message}` };
  }
}

module.exports = { importSportsRegisteredStudentsData, importSportsCourseSetupData, importAddDropData, processAddDropLogic, importRescheduledSportsData };
