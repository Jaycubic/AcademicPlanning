// feedbackImportWorker.js
// Run as a separate process alongside the Express API:
//   node feedbackImportWorker.js
//
// Handles one import job at a time:
//   1. Fetch ONLY the header row → build a column-index → field Map ONCE
//   2. TRUNCATE + sync FeedbackQuestion in a single quick transaction
//   3. Stream data from Google Sheets in chunks of CHUNK_SIZE rows
//      → parse each chunk inline (no full-dataset accumulation)
//      → bulkCreate each chunk in its own short transaction
//   4. Enqueue sentiment analysis as a separate, independent job

'use strict';

const { Worker }      = require('bullmq');
const { google }      = require('googleapis');
const { OAuth2Client } = require('google-auth-library');
const { QueryTypes }  = require('sequelize');

const sequelize                  = require('../config/connection');   // adjust path
const EndTermSemFacultyFeedback  = require('../models/EndTermSemFacultyFeedback');
const FeedbackQuestion           = require('../models/FeedbackQuestion');
const analyzeCommentSentiments   = require('../service/analyzeCommentSentiments');
const { redisConnection, QUEUE_NAME } = require('../queues/feedbackImportQueue');

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------
const SPREADSHEET_ID  = '1xEXmdzQXYjnxtqgs8hmmcw6o_RNZWdaKkh3w8FUSINI';
const SHEET_TAB       = 'End Term Sem Faculty Feedback';
const CHUNK_SIZE      = 1_000;  // rows fetched per Sheets API call
const BULK_SIZE       = 1_000;  // rows per bulkCreate (can differ from CHUNK_SIZE)
const MAX_QUESTIONS   = 22;
const SERVICE_EMAIL   = 'sandeep.yadav@flame.edu.in';

// ---------------------------------------------------------------------------
// Static header-to-field map  (normalised key → DB field name)
// Built ONCE at module load — never rebuilt per row or per job.
// ---------------------------------------------------------------------------
const normalise = (s) => String(s).toLowerCase().replace(/\s+/g, ' ').trim();

/** @type {Map<string, string>}  normalised header → DB field */
const HEADER_FIELD_MAP = new Map(
  Object.entries({
    'term':                                                                    'term',
    'booked places':                                                           'booked_places',
    'course offering id':                                                      'course_offering',
    'credits':                                                                 'credits',
    'department: account name':                                                'department_account_name',
    'pf visiting':                                                             'pf_visiting',
    'primary faculty: full name':                                              'primary_faculty_full_name',
    'primary endterm instructor average':                                      'primary_endterm_instructor_average',
    'primary endterm course average':                                          'primary_endterm_course_average',
    'primary endterm response count':                                          'primary_endterm_response_count',
    'primary faculty credits':                                                 'primary_faculty_credits',
    'primary instructor calc 1':                                               'primary_instructor_calc_1',
    'primary instructor calc 2':                                               'primary_instructor_calc_2',
    'primary instructor weighted average':                                     'primary_instructor_weighted_average',
    'sf visiting':                                                             'sf_visiting',
    'secondary faculty: full name':                                            'secondary_faculty_full_name',
    'secondary endterm instructor average':                                    'secondary_endterm_instructor_average',
    'secondary endterm course average':                                        'secondary_endterm_course_average',
    'secondary endterm response count':                                        'secondary_endterm_response_count',
    'secondary faculty credits':                                               'secondary_faculty_credits',
    'secondary instructor calc 1':                                             'secondary_instructor_calc_1',
    'secondary instructor calc 2':                                             'secondary_instructor_calc_2',
    'secondary instructor weighted average':                                   'secondary_instructor_weighted_average',
    'tf visiting':                                                             'tf_visiting',
    'third faculty: full name':                                                'third_faculty_full_name',
    'third endterm instructor average':                                        'third_endterm_instructor_average',
    'third endterm course average':                                            'third_endterm_course_average',
    'third endterm response count':                                            'third_endterm_response_count',
    'third faculty credits':                                                   'third_faculty_credits',
    'third instructor calc 1':                                                 'third_instructor_calc_1',
    'third instructor calc 2':                                                 'third_instructor_calc_2',
    'third instructor weighted average':                                       'third_instructor_weighted_average',
    'ff visiting':                                                             'ff_visiting',
    'fourth faculty: full name':                                               'fourth_faculty_full_name',
    'fourth endterm course average':                                           'fourth_endterm_course_average',
    'fourth endterm instructor average':                                       'fourth_endterm_instructor_average',
    'fourth endterm response count':                                           'fourth_endterm_response_count',
    'fourth faculty credits':                                                  'fourth_faculty_credits',
    'fourth instructor calc 1':                                                'fourth_instructor_calc_1',
    'fourth instructor calc 2':                                                'fourth_instructor_calc_2',
    'fourth instructor weighted average':                                      'fourth_instructor_weighted_average',
    // Comments column — both variants (with and without trailing "?")
    'do you have any comments or suggestions to improve teaching effectiveness?': 'comments',
    'do you have any comments or suggestions to improve teaching effectiveness':  'comments',
  })
);

// Fields that need integer coercion
const INT_FIELDS = new Set([
  'booked_places','credits',
  'primary_endterm_response_count',  'primary_faculty_credits',
  'secondary_endterm_response_count','secondary_faculty_credits',
  'third_endterm_response_count',    'third_faculty_credits',
  'fourth_endterm_response_count',   'fourth_faculty_credits',
]);

// Fields that need float coercion (averages, calc columns, question scores)
const FLOAT_FIELD_PATTERNS = [
  'average','_calc_','weighted','_visiting',
];

/** True if field should be stored as FLOAT */
const isFloatField = (f) =>
  f.startsWith('q') || FLOAT_FIELD_PATTERNS.some(p => f.includes(p));

/** True if field is a boolean (_visiting) */
const isBoolField = (f) => f.endsWith('_visiting');

// ---------------------------------------------------------------------------
// Google auth helper
// ---------------------------------------------------------------------------

async function buildSheetsClient() {
  const sql  = `SELECT refresh_token FROM app.users
                WHERE email = :email AND refresh_token IS NOT NULL
                ORDER BY id DESC LIMIT 1`;
  const rows = await sequelize.query(sql, {
    replacements: { email: SERVICE_EMAIL },
    type: QueryTypes.SELECT,
  });
  if (!rows.length || !rows[0].refresh_token) {
    throw new Error('No refresh_token found for the service account email');
  }

  const oAuth2Client = new OAuth2Client(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
  );
  oAuth2Client.setCredentials({ refresh_token: rows[0].refresh_token });
  await oAuth2Client.getAccessToken(); // throws on failure

  return google.sheets({ version: 'v4', auth: oAuth2Client });
}

// ---------------------------------------------------------------------------
// Sheets fetch helpers
// ---------------------------------------------------------------------------

/**
 * Resolve the exact tab name in the spreadsheet.
 * Tries SHEET_TAB first, then the first available tab.
 */
async function resolveSheetName(sheets) {
  const meta = await sheets.spreadsheets.get({ spreadsheetId: SPREADSHEET_ID });
  const tabs  = meta.data.sheets.map(s => s.properties.title);
  console.info('[Worker] Available tabs:', tabs);

  // Exact match first, then case-insensitive, then first tab
  return (
    tabs.find(t => t === SHEET_TAB) ||
    tabs.find(t => t.toLowerCase() === SHEET_TAB.toLowerCase()) ||
    tabs[0]
  );
}

/**
 * Fetch a specific row range from the sheet.
 * Uses UNFORMATTED_VALUE so formula cells return JS numbers.
 * Returns the raw rows array (may be shorter than requested at EOF).
 *
 * @param {object} sheets   - googleapis sheets client
 * @param {string} tabName
 * @param {number} startRow - 1-based, inclusive
 * @param {number} endRow   - 1-based, inclusive
 * @returns {Promise<any[][]>}
 */
async function fetchRows(sheets, tabName, startRow, endRow) {
  const range  = `'${tabName}'!A${startRow}:BZ${endRow}`;
  const result = await sheets.spreadsheets.values.get({
    spreadsheetId:     SPREADSHEET_ID,
    range,
    valueRenderOption: 'UNFORMATTED_VALUE',
  });
  return result.data.values || [];
}

// ---------------------------------------------------------------------------
// Row parsing
// ---------------------------------------------------------------------------

/**
 * Convert a raw Sheet row array into a DB record object.
 * Uses the pre-built colMap (colIndex → {field, type}) for O(1) column lookup.
 * Skips rows with a missing course_offering.
 *
 * @param {any[]}   row
 * @param {Map<number,{field:string,type:string}>} colMap
 * @param {number}  numQuestions
 * @returns {object|null}  null means skip this row
 */
function parseRow(row, colMap, numQuestions) {
  const rec = {};

  for (const [colIdx, { field, type }] of colMap) {
    const val = row[colIdx] ?? null;

    if (type === 'int') {
      rec[field] = (val !== null && val !== '') ? parseInt(val, 10) : null;
    } else if (type === 'float') {
      rec[field] = (val !== null && val !== '') ? parseFloat(val) : null;
    } else if (type === 'bool') {
      rec[field] = val !== null ? (String(val).toUpperCase() === 'TRUE') : false;
    } else {
      rec[field] = (val !== null && val !== '') ? val : null;
    }
  }

  // Skip blank / header-repeat rows
  if (!rec['course_offering']) return null;

  // Null-fill unused question columns so the model always gets 22 values
  for (let q = numQuestions + 1; q <= MAX_QUESTIONS; q++) {
    rec[`q${q}`] = null;
  }

  return rec;
}

// ---------------------------------------------------------------------------
// Column-index → field map builder (called ONCE per job, after header fetch)
// ---------------------------------------------------------------------------

/**
 * Build a Map<colIndex, {field, type}> from the header row.
 * This map is reused for every data row — O(1) field lookup with no string ops.
 *
 * @param {string[]} headers
 * @returns {{
 *   colMap: Map<number,{field:string,type:string}>,
 *   creditsIndex: number,
 *   deptIndex: number,
 *   numQuestions: number,
 * }}
 */
function buildColMap(headers) {
  const creditsIndex = headers.findIndex(h => normalise(h) === 'credits');
  const deptIndex    = headers.findIndex(h => normalise(h) === 'department: account name');

  if (creditsIndex === -1 || deptIndex === -1) {
    throw new Error('Required headers (Credits, Department: Account Name) not found in sheet');
  }

  const numQuestions = deptIndex - creditsIndex - 1;
  if (numQuestions > MAX_QUESTIONS) {
    throw new Error(`Too many questions (${numQuestions}); max ${MAX_QUESTIONS} supported`);
  }

  /** @type {Map<number, {field:string, type:string}>} */
  const colMap = new Map();

  headers.forEach((h, i) => {
    if (!h) return;
    const norm  = normalise(h);
    let   field = HEADER_FIELD_MAP.get(norm) || null;

    // Question columns: between credits and department
    if (!field && i > creditsIndex && i < deptIndex) {
      field = `q${i - creditsIndex}`;
    }

    if (!field) return;

    // Determine coercion type once
    let type;
    if (INT_FIELDS.has(field)) {
      type = 'int';
    } else if (isBoolField(field)) {
      type = 'bool';
    } else if (isFloatField(field)) {
      type = 'float';
    } else {
      type = 'str';
    }

    colMap.set(i, { field, type });
  });

  // Diagnostics
  const missingCalc = [
    'primary_instructor_calc_1','primary_instructor_calc_2','primary_instructor_weighted_average',
    'secondary_instructor_calc_1','secondary_instructor_calc_2','secondary_instructor_weighted_average',
    'third_instructor_calc_1','third_instructor_calc_2','third_instructor_weighted_average',
    'fourth_instructor_calc_1','fourth_instructor_calc_2','fourth_instructor_weighted_average',
  ].filter(f => ![...colMap.values()].some(v => v.field === f));

  if (missingCalc.length) {
    console.warn('[Worker] Calc/weighted columns not found in sheet:', missingCalc);
  }

  const commentsCol = [...colMap.entries()].find(([, v]) => v.field === 'comments');
  if (!commentsCol) {
    console.warn('[Worker] Comments column NOT found — check sheet header name');
  } else {
    console.info(`[Worker] Comments column found at index ${commentsCol[0]}`);
  }

  console.info(`[Worker] colMap built: ${colMap.size} mapped columns, ${numQuestions} questions`);
  return { colMap, creditsIndex, deptIndex, numQuestions };
}

// ---------------------------------------------------------------------------
// Core job processor
// ---------------------------------------------------------------------------

async function processJob(job) {
  const startedAt = Date.now();
  console.info(`[Worker] Job ${job.id} started`);

  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
    throw new Error('Missing GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET in environment');
  }

  // ── 1. Google auth ─────────────────────────────────────────────────────────
  const sheets  = await buildSheetsClient();
  const tabName = await resolveSheetName(sheets);
  console.info(`[Worker] Using tab: "${tabName}"`);

  // ── 2. Fetch header row only ───────────────────────────────────────────────
  const headerRows = await fetchRows(sheets, tabName, 1, 1);
  if (!headerRows.length) throw new Error('Sheet appears to be empty (no header row)');

  const headers = headerRows[0].map(h =>
    (h !== null && h !== undefined) ? String(h).trim() : ''
  );

  // Validate required columns are present
  const required = ['Term','Booked Places','Course Offering ID','Credits','Department: Account Name'];
  const missing  = required.filter(r => !headers.some(h => normalise(h) === normalise(r)));
  if (missing.length) throw new Error(`Missing required headers: ${missing.join(', ')}`);

  // ── 3. Build column map ONCE ───────────────────────────────────────────────
  const { colMap, creditsIndex, numQuestions } = buildColMap(headers);

  // Extract question text labels (used when syncing FeedbackQuestion)
  const questionTexts = [];
  for (let i = 0; i < numQuestions; i++) {
    questionTexts.push(headers[creditsIndex + 1 + i] || `Question ${i + 1}`);
  }

  await job.updateProgress(5);

  // ── 4. Quick setup transaction: TRUNCATE + sync questions ──────────────────
  // Kept as a tiny, fast transaction so DB locks are held for milliseconds only.
  await sequelize.transaction(async (t) => {
    // Rebuild question definitions
    await FeedbackQuestion.destroy({ where: {}, truncate: true, transaction: t });
    await FeedbackQuestion.bulkCreate(
      questionTexts.map((text, idx) => ({
        question_order: idx + 1,
        question_text:  text,
      })),
      { transaction: t }
    );

    // TRUNCATE ... CASCADE clears the parent + all FK children atomically
    await sequelize.query(
      'TRUNCATE TABLE app.end_term_sem_faculty_feedback CASCADE',
      { transaction: t }
    );
  });

  console.info(`[Worker] Truncated table and synced ${numQuestions} questions.`);
  await job.updateProgress(10);

  // ── 5. Stream data in CHUNK_SIZE rows, bulkCreate per chunk ────────────────
  let totalImported  = 0;
  let chunkIndex     = 0;
  let isLastChunk    = false;

  while (!isLastChunk) {
    const startRow = 2 + chunkIndex * CHUNK_SIZE;         // row 2 = first data row
    const endRow   = startRow + CHUNK_SIZE - 1;

    const rawRows = await fetchRows(sheets, tabName, startRow, endRow);

    // Fewer rows than CHUNK_SIZE → this is the final chunk
    isLastChunk = rawRows.length < CHUNK_SIZE;

    if (rawRows.length === 0) break;

    // ── Parse rows inline — no large array accumulation ──────────────────
    const records = [];
    for (const rawRow of rawRows) {
      // Skip entirely blank rows
      if (!rawRow || !rawRow.some(c => c !== null && c !== undefined && c !== '')) continue;

      const rec = parseRow(rawRow, colMap, numQuestions);
      if (rec) records.push(rec);
    }

    // ── Bulk insert this chunk ─────────────────────────────────────────────
    if (records.length > 0) {
      // Split into BULK_SIZE sub-batches for very large chunks
      for (let i = 0; i < records.length; i += BULK_SIZE) {
        const batch = records.slice(i, i + BULK_SIZE);
        await sequelize.transaction(async (t) => {
          await EndTermSemFacultyFeedback.bulkCreate(batch, {
            transaction:      t,
            validate:         false,  // headers already validated; skip per-row validate for speed
            ignoreDuplicates: false,
          });
        });
        totalImported += batch.length;
      }
    }

    chunkIndex++;

    // Progress: 10–95 % during data load
    const progress = Math.min(95, 10 + Math.floor((chunkIndex * CHUNK_SIZE / 50_000) * 85));
    await job.updateProgress(progress);

    console.info(
      `[Worker] Chunk ${chunkIndex}: fetched ${rawRows.length} rows, ` +
      `inserted ${records.length} records (total: ${totalImported})`
    );
  }

  await job.updateProgress(97);

  // ── 6. Trigger sentiment analysis as a fire-and-forget background task ─────
  // Do NOT await — let this run independently of the import response.
  analyzeCommentSentiments({ forceRerun: true })
    .then(r  => console.info('[Worker][auto-sentiment]', r.message))
    .catch(e => console.error('[Worker][auto-sentiment] failed:', e.message));

  await job.updateProgress(100);

  const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1);
  const result  = {
    success:      true,
    totalImported,
    numQuestions,
    message: `Successfully imported ${totalImported} records (${numQuestions}/${MAX_QUESTIONS} questions synced) in ${elapsed}s.`,
  };

  console.info(`[Worker] Job ${job.id} complete — ${result.message}`);
  return result;
}

// ---------------------------------------------------------------------------
// Worker bootstrap
// ---------------------------------------------------------------------------

const worker = new Worker(QUEUE_NAME, processJob, {
  connection:  redisConnection,
  concurrency: 1, // import jobs are heavy; run one at a time
});

worker.on('completed', (job, result) => {
  console.info(`[Worker] Job ${job.id} completed: ${result.message}`);
});

worker.on('failed', (job, err) => {
  console.error(`[Worker] Job ${job?.id} failed: ${err.message}`);
});

worker.on('error', (err) => {
  console.error('[Worker] Unhandled worker error:', err);
});

console.info('[Worker] Feedback import worker started…');

// Graceful shutdown
const shutdown = async (signal) => {
  console.info(`[Worker] ${signal} — shutting down…`);
  await worker.close();
  await redisConnection.quit();
  process.exit(0);
};
process.on('SIGINT',  () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));