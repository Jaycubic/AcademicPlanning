const { google } = require('googleapis');
const { OAuth2Client } = require('google-auth-library');
const sequelize = require('../config/connection');
const { Op, QueryTypes } = require('sequelize');
const MidTermFacultyFeedback = require('../models/MidTermFacultyFeedback');
const FeedbackQuestion = require('../models/FeedbackQuestion');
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

async function importMidTermFacultyFeedbackData() {
  console.log('Starting importMidTermFacultyFeedbackData...');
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
    "Mid Term Faculty Feedback!A:T",
    "'Mid Term Faculty Feedback'!A:T",
    ...sheetInfo.map(s => `${s.title}!A:T`), // Try all sheet names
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
  const headers = values[0].map(h => h ? h.trim() : '');
  console.log('Headers:', JSON.stringify(headers));

  // Header to field mapping
  const headerToField = {
    'Course feedback Name': 'course_feedback_name',
    'Primary Faculty: Full Name': 'primary_faculty_full_name',
    'PF Visiting': 'pf_visiting',
    'Secondary Faculty: Full Name': 'secondary_faculty_full_name',
    'SF Visiting': 'sf_visiting',
    'Third Faculty: Full Name': 'third_faculty_full_name',
    'TF Visiting': 'tf_visiting',
    'Fourth Faculty: Full Name': 'fourth_faculty_full_name',
    'FF Visiting': 'ff_visiting',
    'Department: Account Name': 'department_account_name',
    'Course Offering ID': 'course_offering',
  };

  // Find question range - fixed based on structure: questions start at index 9 (J), end before Department (index 18)
  const questionStartIndex = 9; // J
  const questionEndIndex = 17; // R
  const numQuestions = questionEndIndex - questionStartIndex + 1; // 9
  if (numQuestions !== 9) {
    return { success: false, message: `Expected 9 questions, found ${numQuestions}` };
  }
  console.log(`Detected ${numQuestions} questions`);

  // Required columns check
  const requiredHeaders = ['Course feedback Name', 'Department: Account Name', 'Course Offering ID'];
  const missingHeaders = requiredHeaders.filter(h => !headers.includes(h));
  if (missingHeaders.length > 0) {
    return { success: false, message: `Missing required headers: ${missingHeaders.join(', ')}` };
  }

  const dataRows = values.slice(1);
  console.log(`Data rows count: ${dataRows.length}`);
  if (dataRows.length === 0) {
    return { success: false, message: "No records found in the sheet to import" };
  }

  // Validate required fields
  console.log('Validating required fields...');
  const errors = [];
  const requiredFields = ['course_feedback_name', 'course_offering'];
  dataRows.forEach((row, idx) => {
    const rowDict = {};
    headers.forEach((h, i) => {
      if (!h) return;
      const cleanHeader = headerToField[h] || null;
      if (cleanHeader) {
        rowDict[cleanHeader] = row[i] || null;
      }
    });
    requiredFields.forEach(f => {
      if (!rowDict[f]) {
        errors.push(`Row ${idx + 2}: Field "${f}" cannot be null.`);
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
      // Sync questions table (truncate & rebuild for flexibility)
      await FeedbackQuestion.destroy({ where: {}, transaction: t, truncate: true });
      for (let i = 0; i < numQuestions; i++) {
        const qText = headers[questionStartIndex + i];
        await FeedbackQuestion.create({
          question_order: i + 1,
          question_text: qText,
        }, { transaction: t });
      }
      console.log(`Synced ${numQuestions} questions to feedback_questions table`);

      // Fetch existing records' course_offering
      const existingRecords = await MidTermFacultyFeedback.findAll({
        attributes: ['course_offering'],
        where: { course_offering: { [SequelizeOp.ne]: null } },
        raw: true,
        transaction: t,
      });
      const dbCourseOfferings = new Set(existingRecords.map(r => r.course_offering));
      console.log(`Existing course_offerings in DB: ${dbCourseOfferings.size}`);
      const wasEmpty = dbCourseOfferings.size === 0;

      const sheetCourseOfferings = new Set();
      const upsertDataList = [];
      dataRows.forEach((row) => {
        const rowDict = {};
        headers.forEach((h, i) => {
          if (!h) return;
          let field = headerToField[h];
          if (!field && i >= questionStartIndex && i <= questionEndIndex) {
            const qOrder = i - questionStartIndex + 1;
            field = `q${qOrder}`;
          }
          if (field) {
            let val = row[i];
            if (field.endsWith('_visiting')) {
              rowDict[field] = val ? (val.toUpperCase() === 'TRUE' || val.toLowerCase() === 'true' || val.toLowerCase() === 'yes') : false;
            } else if (field.startsWith('q') && parseInt(field.slice(1)) <= 5) {
              // q1-q5: boolean (Yes/No)
              rowDict[field] = val ? (val.toLowerCase() === 'yes' || val.toLowerCase() === 'true') : false;
            } else if (field.startsWith('q') && parseInt(field.slice(1)) > 5) {
              // q6-q9: text
              rowDict[field] = val || null;
            } else {
              rowDict[field] = val || null;
            }
          }
        });
        const courseOffering = rowDict['course_offering'];
        if (!courseOffering) return;
        sheetCourseOfferings.add(courseOffering);
        upsertDataList.push(rowDict);
      });

      console.log(`Sheet course_offerings: ${sheetCourseOfferings.size}, Upsert data list: ${upsertDataList.length}`);

      let appended = 0;
      let updated = 0;
      let removed = 0;

      // Remove records in DB but not in sheet
      const toRemoveCourseOfferings = Array.from(dbCourseOfferings).filter(c => !sheetCourseOfferings.has(c));
      console.log(`Records to remove: ${toRemoveCourseOfferings.length}`);
      if (toRemoveCourseOfferings.length > 0) {
        removed = await MidTermFacultyFeedback.destroy({
          where: { course_offering: { [SequelizeOp.in]: toRemoveCourseOfferings } },
          transaction: t,
        });
        console.log(`Removed ${removed} records`);
      }

      // Upsert each row (uses unique course_offering)
      for (let i = 0; i < upsertDataList.length; i++) {
        const upsertData = upsertDataList[i];
        const [instance, created] = await MidTermFacultyFeedback.upsert(upsertData, { transaction: t });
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
        message = `Successfully imported ${appended} records into an empty table (synced ${numQuestions}/9 questions).`;
      } else {
        message = `Sync completed: ${appended} rows appended, ${updated} rows updated, ${removed} rows removed (questions: ${numQuestions}/9).`;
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

module.exports = { importMidTermFacultyFeedbackData };