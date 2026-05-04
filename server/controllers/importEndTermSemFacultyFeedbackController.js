// server/controllers/importEndTermSemFacultyFeedbackController.js
const { google } = require('googleapis');
const { OAuth2Client } = require('google-auth-library');
const sequelize = require('../config/connection');
const { Op, QueryTypes } = require('sequelize');
const EndTermSemFacultyFeedback = require('../models/EndTermSemFacultyFeedback');
const FeedbackQuestion = require('../models/FeedbackQuestion');
const { Op: SequelizeOp } = require('sequelize');
const analyzeCommentSentiments = require('../service/analyzeCommentSentiments');
const CommentAnalysis = require('../models/CommentAnalysis');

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

async function importEndTermSemFacultyFeedbackData() {
  console.log('Starting importEndTermSemFacultyFeedbackData...');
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

  // Try multiple possible ranges — A:BZ covers up to 78 columns (enough for all faculty blocks)
  const possibleRanges = [
    "End Term Sem Faculty Feedback!A:BZ",
    "'End Term Sem Faculty Feedback'!A:BZ",
    ...sheetInfo.map(s => `${s.title}!A:BZ`), // Try all sheet names
  ];

  let fetchSuccess = false;
  for (const range of possibleRanges) {
    try {
      console.log(`Trying to fetch data with range: ${range}`);
      const result = await sheets.spreadsheets.values.get({
        spreadsheetId: '1xEXmdzQXYjnxtqgs8hmmcw6o_RNZWdaKkh3w8FUSINI',
        range: range,
        valueRenderOption: 'UNFORMATTED_VALUE', // fetch computed values, not raw formulas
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
  // UNFORMATTED_VALUE returns numbers for formula cells; header row is always text,
  // but guard with String() just in case a header cell somehow has a numeric value.
  const headers = values[0].map(h => (h !== null && h !== undefined) ? String(h).trim() : '');
  console.log('Headers:', JSON.stringify(headers));

  // ── Diagnostic: report the exact comments column header found in the sheet ──
  const commentsColIndex = headers.findIndex(h =>
    h.toLowerCase().includes('comments or suggestions')
  );
  if (commentsColIndex === -1) {
    console.warn('[DIAGNOSTIC] Comments column NOT found in sheet headers! Check sheet column name.');
  } else {
    console.log(`[DIAGNOSTIC] Comments column found at index ${commentsColIndex}, exact header: "${headers[commentsColIndex]}"`);
  }

  // Header to field mapping
  const headerToField = {
    'Term': 'term',
    'Booked Places': 'booked_places',
    'Course Offering ID': 'course_offering',
    'Credits': 'credits',
    'Department: Account Name': 'department_account_name',
    'PF Visiting': 'pf_visiting',
    'Primary Faculty: Full Name': 'primary_faculty_full_name',
    'Primary EndTerm Instructor Average': 'primary_endterm_instructor_average',
    'Primary EndTerm Course Average': 'primary_endterm_course_average',
    'Primary EndTerm Response Count': 'primary_endterm_response_count',
    'Primary Faculty Credits': 'primary_faculty_credits',
    'Primary Instructor Calc 1': 'primary_instructor_calc_1',
    'Primary Instructor Calc 2': 'primary_instructor_calc_2',
    'Primary Instructor Weighted Average': 'primary_instructor_weighted_average',
    'SF Visiting': 'sf_visiting',
    'Secondary Faculty: Full Name': 'secondary_faculty_full_name',
    'Secondary EndTerm Instructor Average': 'secondary_endterm_instructor_average',
    'Secondary EndTerm Course Average': 'secondary_endterm_course_average',
    'Secondary EndTerm Response Count': 'secondary_endterm_response_count',
    'Secondary Faculty Credits': 'secondary_faculty_credits',
    'Secondary Instructor Calc 1': 'secondary_instructor_calc_1',
    'Secondary Instructor Calc 2': 'secondary_instructor_calc_2',
    'Secondary Instructor Weighted Average': 'secondary_instructor_weighted_average',
    'TF Visiting': 'tf_visiting',
    'Third Faculty: Full Name': 'third_faculty_full_name',
    'Third EndTerm Instructor Average': 'third_endterm_instructor_average',
    'Third EndTerm Course Average': 'third_endterm_course_average',
    'Third EndTerm Response Count': 'third_endterm_response_count',
    'Third Faculty Credits': 'third_faculty_credits',
    'Third Instructor Calc 1': 'third_instructor_calc_1',
    'Third Instructor Calc 2': 'third_instructor_calc_2',
    'Third Instructor Weighted Average': 'third_instructor_weighted_average',
    'FF Visiting': 'ff_visiting',
    'Fourth Faculty: Full Name': 'fourth_faculty_full_name',
    'Fourth EndTerm Course Average': 'fourth_endterm_course_average',
    'Fourth EndTerm Instructor Average': 'fourth_endterm_instructor_average',
    'Fourth EndTerm Response Count': 'fourth_endterm_response_count',
    'Fourth Faculty Credits': 'fourth_faculty_credits',
    'Fourth Instructor Calc 1': 'fourth_instructor_calc_1',
    'Fourth Instructor Calc 2': 'fourth_instructor_calc_2',
    'Fourth Instructor Weighted Average': 'fourth_instructor_weighted_average',
    // ── Comments column ──────────────────────────────────────────────────────
    // The sheet header has been observed both with and without a trailing "?".
    // Register both so the normalised lookup matches either variant.
    'Do you have any comments or suggestions to improve teaching effectiveness?': 'comments',
    'Do you have any comments or suggestions to improve teaching effectiveness':  'comments',
  };

  // -----------------------------------------------------------------
  // Build a normalised (lowercase + collapsed whitespace) lookup so
  // header matching is robust against case or spacing differences.
  // -----------------------------------------------------------------
  const normalise = (s) => String(s).toLowerCase().replace(/\s+/g, ' ').trim();
  const normalisedHeaderToField = {};
  Object.entries(headerToField).forEach(([k, v]) => {
    normalisedHeaderToField[normalise(k)] = v;
  });

  // --- Diagnostic: log which calc-column headers were actually found ---
  const calcExpected = [
    'Primary Instructor Calc 1', 'Primary Instructor Calc 2', 'Primary Instructor Weighted Average',
    'Secondary Instructor Calc 1', 'Secondary Instructor Calc 2', 'Secondary Instructor Weighted Average',
    'Third Instructor Calc 1', 'Third Instructor Calc 2', 'Third Instructor Weighted Average',
    'Fourth Instructor Calc 1', 'Fourth Instructor Calc 2', 'Fourth Instructor Weighted Average',
  ];
  calcExpected.forEach(expectedName => {
    const normExpected = normalise(expectedName);
    const found = headers.find(h => normalise(h) === normExpected);
    if (found) {
      console.log(`[CALC HEADER FOUND]     expected="${expectedName}" -> actual="${found}" (col ${headers.indexOf(found)})`);
    } else {
      // Show all headers that contain 'calc' or 'weighted' for easier debugging
      const similar = headers.filter(h => normalise(h).includes('calc') || normalise(h).includes('weighted'));
      console.warn(`[CALC HEADER MISSING]   expected="${expectedName}" not found. Similar headers in sheet: ${JSON.stringify(similar)}`);
    }
  });
  // -------------------------------------------------------------------

  // Find question range
  const creditsIndex = headers.findIndex(h => normalise(h) === 'credits');
  const deptIndex = headers.findIndex(h => normalise(h) === 'department: account name');
  if (creditsIndex === -1 || deptIndex === -1) {
    return { success: false, message: 'Required headers (Credits, Department: Account Name) not found' };
  }
  const numQuestions = deptIndex - creditsIndex - 1;
  if (numQuestions > 22) {
    return { success: false, message: `Too many questions (${numQuestions}); max 22 supported` };
  }
  console.log(`Detected ${numQuestions} questions`);

  // Required columns check (use normalised matching)
  const requiredHeaders = ['Term', 'Booked Places', 'Course Offering ID', 'Credits', 'Department: Account Name'];
  const missingHeaders = requiredHeaders.filter(req => !headers.some(h => normalise(h) === normalise(req)));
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
  const requiredFields = ['term', 'course_offering', 'credits'];
  dataRows.forEach((row, idx) => {
    const rowDict = {};
    headers.forEach((h, i) => {
      if (!h) return;
      // Use normalised lookup so case/spacing differences don't cause silent nulls
      const cleanHeader = normalisedHeaderToField[normalise(h)] || null;
      if (cleanHeader) {
        rowDict[cleanHeader] = row[i] ?? null;
      }
    });
    requiredFields.forEach(f => {
      if (rowDict[f] === null || rowDict[f] === undefined || rowDict[f] === '') {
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
        const qText = headers[creditsIndex + 1 + i];
        await FeedbackQuestion.create({
          question_order: i + 1,
          question_text: qText,
        }, { transaction: t });
      }
      console.log(`Synced ${numQuestions} questions to feedback_questions table`);

      // Use raw TRUNCATE ... CASCADE so Postgres atomically clears the parent table
      // AND all FK-referencing child tables (e.g. comment_analysis) in one statement.
      // Sequelize's .destroy({ truncate: true }) emits a plain TRUNCATE without CASCADE
      // which Postgres blocks whenever any child table still has rows.
      await sequelize.query(
        'TRUNCATE TABLE app.end_term_sem_faculty_feedback CASCADE',
        { transaction: t }
      );
      console.log('Table end_term_sem_faculty_feedback (+ FK children) truncated via CASCADE.');

      const upsertDataList = [];
      dataRows.forEach((row) => {
        const rowDict = {};
        headers.forEach((h, i) => {
          if (!h) return;
          // Use normalised lookup so case/spacing differences don't cause silent nulls
          let field = normalisedHeaderToField[normalise(h)];
          if (!field && i > creditsIndex && i < deptIndex) {
            const qOrder = i - creditsIndex;
            field = `q${qOrder}`;
          }
          if (field) {
            // With UNFORMATTED_VALUE the API returns JS numbers for formula cells
            // and strings for text cells. val may be 0 (falsy) so use ?? null.
            let val = row[i] ?? null;
            if (field === 'booked_places' || field.includes('response_count') || field.includes('_credits') || field === 'credits') {
              rowDict[field] = val !== null && val !== '' ? parseInt(val, 10) : null;
            } else if (field.includes('average') || field.startsWith('q') || field.includes('_calc_') || field.includes('weighted')) {
              // val is already a JS number when UNFORMATTED_VALUE is used; parseFloat is safe either way
              rowDict[field] = val !== null && val !== '' ? parseFloat(val) : null;
            } else if (field.endsWith('_visiting')) {
              rowDict[field] = val !== null ? (String(val).toUpperCase() === 'TRUE') : false;
            } else {
              rowDict[field] = val !== '' ? val : null;
            }
          }
        });
        const courseOffering = rowDict['course_offering'];
        if (!courseOffering) return;
        // Set unused q to null if numQuestions <22
        for (let q = numQuestions + 1; q <= 22; q++) {
          rowDict[`q${q}`] = null;
        }
        upsertDataList.push(rowDict);
      });

      console.log(`Upsert data list: ${upsertDataList.length}`);

      let importedCount = 0;

      // Create each row
      for (let i = 0; i < upsertDataList.length; i++) {
        const upsertData = upsertDataList[i];
        await EndTermSemFacultyFeedback.create(upsertData, { transaction: t });
        importedCount++;
        if (i % 100 === 0) {
          console.log(`Processed ${i + 1}/${upsertDataList.length} rows`);
        }
      }

      const message = `Successfully imported ${importedCount} records after truncating the table (synced ${numQuestions}/22 questions).`;
      console.log('Transaction successful:', message);
      return { success: true, message };
    });

    // Auto-trigger sentiment analysis in background after successful import.
    // We deliberately do NOT await — the import HTTP response returns immediately
    // and the analysis runs asynchronously behind the scenes.
    if (transactionResult.success) {
      analyzeCommentSentiments({ forceRerun: true })
        .then((r) => console.log('[auto-sentiment]', r.message))
        .catch((e) => console.error('[auto-sentiment] failed:', e.message));
    }

    return transactionResult;
  } catch (e) {
    console.error('Database transaction failed:', e);
    return { success: false, message: `Failed to sync data into DB: ${e.message}` };
  }
}

module.exports = { importEndTermSemFacultyFeedbackData };