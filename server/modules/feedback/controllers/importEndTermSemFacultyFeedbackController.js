// server/controllers/importEndTermSemFacultyFeedbackController.js
// Handles enqueuing feedback import jobs and provides the core logic for the worker.
// Reorganizing logic here keeps the import definition centralized.

'use strict';

const { google }      = require('googleapis');
const { OAuth2Client } = require('google-auth-library');
const sequelize      = require('../../../config/connection');
const { QueryTypes }  = require('sequelize');
const EndTermSemFacultyFeedback  = require('../../../models/EndTermSemFacultyFeedback');
const FeedbackQuestion           = require('../../../models/FeedbackQuestion');
const analyzeCommentSentiments   = require('../../../service/analyzeCommentSentiments');
const { enqueueFeedbackImport, getImportJob } = require('../../../queues/feedbackImportQueue');

// ---------------------------------------------------------------------------
// Constants (imported from feedbackImportWorker.js logic)
// ---------------------------------------------------------------------------
const SPREADSHEET_ID  = '1xEXmdzQXYjnxtqgs8hmmcw6o_RNZWdaKkh3w8FUSINI';
const SHEET_TAB       = 'End Term Sem Faculty Feedback';
const CHUNK_SIZE      = 1_000;  // rows fetched per Sheets API call
const BULK_SIZE       = 1_000;  // rows per bulkCreate
const MAX_QUESTIONS   = 22;
const SERVICE_EMAIL   = 'sandeep.yadav@flame.edu.in';

// ---------------------------------------------------------------------------
// Mapping & Helpers
// ---------------------------------------------------------------------------
const normalise = (s) => String(s).toLowerCase().replace(/\s+/g, ' ').trim();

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
    'do you have any comments or suggestions to improve teaching effectiveness?': 'comments',
    'do you have any comments or suggestions to improve teaching effectiveness':  'comments',
  })
);

const INT_FIELDS = new Set([
  'booked_places','credits',
  'primary_endterm_response_count',  'primary_faculty_credits',
  'secondary_endterm_response_count','secondary_faculty_credits',
  'third_endterm_response_count',    'third_faculty_credits',
  'fourth_endterm_response_count',   'fourth_faculty_credits',
]);

const FLOAT_FIELD_PATTERNS = ['average','_calc_','weighted','_visiting'];
const isFloatField = (f) => f.startsWith('q') || FLOAT_FIELD_PATTERNS.some(p => f.includes(p));
const isBoolField = (f) => f.endsWith('_visiting');

// ---------------------------------------------------------------------------
// Token Helper (Reference Style)
// ---------------------------------------------------------------------------
async function findUserRowWithRefreshToken() {
  const sql = `SELECT refresh_token FROM app.users WHERE email = :email AND refresh_token IS NOT NULL ORDER BY id DESC LIMIT 1`;
  const replacements = { email: SERVICE_EMAIL };
  try {
    const rows = await sequelize.query(sql, { replacements, type: QueryTypes.SELECT });
    return rows.length > 0 ? rows[0] : null;
  } catch (error) {
    console.error('Error querying for refresh_token:', error);
    return null;
  }
}

// ---------------------------------------------------------------------------
// Import Logic (Moved from Worker)
// ---------------------------------------------------------------------------

async function resolveSheetName(sheets) {
  const meta = await sheets.spreadsheets.get({ spreadsheetId: SPREADSHEET_ID });
  const tabs  = meta.data.sheets.map(s => s.properties.title);
  return tabs.find(t => t === SHEET_TAB) || tabs.find(t => t.toLowerCase() === SHEET_TAB.toLowerCase()) || tabs[0];
}

async function fetchRows(sheets, tabName, startRow, endRow) {
  const range  = `'${tabName}'!A${startRow}:BZ${endRow}`;
  const result = await sheets.spreadsheets.values.get({
    spreadsheetId:     SPREADSHEET_ID,
    range,
    valueRenderOption: 'UNFORMATTED_VALUE',
  });
  return result.data.values || [];
}

function buildColMap(headers) {
  const creditsIndex = headers.findIndex(h => normalise(h) === 'credits');
  const deptIndex    = headers.findIndex(h => normalise(h) === 'department: account name');

  if (creditsIndex === -1 || deptIndex === -1) {
    throw new Error('Required headers (Credits, Department: Account Name) not found in sheet');
  }

  const numQuestions = deptIndex - creditsIndex - 1;
  const colMap = new Map();

  headers.forEach((h, i) => {
    if (!h) return;
    const norm  = normalise(h);
    let   field = HEADER_FIELD_MAP.get(norm) || null;

    if (!field && i > creditsIndex && i < deptIndex) {
      field = `q${i - creditsIndex}`;
    }

    if (!field) return;

    let type;
    if (INT_FIELDS.has(field)) type = 'int';
    else if (isBoolField(field)) type = 'bool';
    else if (isFloatField(field)) type = 'float';
    else type = 'str';

    colMap.set(i, { field, type });
  });

  return { colMap, creditsIndex, numQuestions };
}

function parseRow(row, colMap, numQuestions) {
  const rec = {};
  for (const [colIdx, { field, type }] of colMap) {
    const val = row[colIdx] ?? null;
    if (type === 'int') rec[field] = (val !== null && val !== '') ? parseInt(val, 10) : null;
    else if (type === 'float') rec[field] = (val !== null && val !== '') ? parseFloat(val) : null;
    else if (type === 'bool') rec[field] = val !== null ? (String(val).toUpperCase() === 'TRUE') : false;
    else rec[field] = (val !== null && val !== '') ? val : null;
  }
  if (!rec['course_offering']) return null;
  for (let q = numQuestions + 1; q <= MAX_QUESTIONS; q++) rec[`q${q}`] = null;
  return rec;
}

/**
 * Core import logic executed by the worker.
 */
async function runFeedbackImport(job) {
  const { refreshToken } = job.data;
  if (!refreshToken) throw new Error('No refresh token provided in job data');

  const oAuth2Client = new OAuth2Client(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET);
  oAuth2Client.setCredentials({ refresh_token: refreshToken });
  await oAuth2Client.getAccessToken();

  const sheets  = google.sheets({ version: 'v4', auth: oAuth2Client });
  const tabName = await resolveSheetName(sheets);

  const headerRows = await fetchRows(sheets, tabName, 1, 1);
  if (!headerRows.length) throw new Error('Sheet appears to be empty');

  const headers = headerRows[0].map(h => (h !== null && h !== undefined) ? String(h).trim() : '');
  const { colMap, creditsIndex, numQuestions } = buildColMap(headers);

  const questionTexts = [];
  for (let i = 0; i < numQuestions; i++) {
    questionTexts.push(headers[creditsIndex + 1 + i] || `Question ${i + 1}`);
  }

  await job.updateProgress(5);

  await sequelize.transaction(async (t) => {
    await FeedbackQuestion.destroy({ where: {}, truncate: true, transaction: t });
    await FeedbackQuestion.bulkCreate(questionTexts.map((text, idx) => ({
      question_order: idx + 1,
      question_text:  text,
    })), { transaction: t });

    await sequelize.query('TRUNCATE TABLE app.end_term_sem_faculty_feedback CASCADE', { transaction: t });
  });

  await job.updateProgress(10);

  let totalImported = 0;
  let chunkIndex = 0;
  let isLastChunk = false;

  while (!isLastChunk) {
    const startRow = 2 + chunkIndex * CHUNK_SIZE;
    const endRow   = startRow + CHUNK_SIZE - 1;
    const rawRows = await fetchRows(sheets, tabName, startRow, endRow);
    isLastChunk = rawRows.length < CHUNK_SIZE;
    if (rawRows.length === 0) break;

    const records = [];
    for (const rawRow of rawRows) {
      if (!rawRow || !rawRow.some(c => c !== null && c !== undefined && c !== '')) continue;
      const rec = parseRow(rawRow, colMap, numQuestions);
      if (rec) records.push(rec);
    }

    if (records.length > 0) {
      for (let i = 0; i < records.length; i += BULK_SIZE) {
        const batch = records.slice(i, i + BULK_SIZE);
        await sequelize.transaction(async (t) => {
          await EndTermSemFacultyFeedback.bulkCreate(batch, { transaction: t, validate: false });
        });
        totalImported += batch.length;
      }
    }
    chunkIndex++;
    const progress = Math.min(95, 10 + Math.floor((chunkIndex * CHUNK_SIZE / 50_000) * 85));
    await job.updateProgress(progress);
  }

  analyzeCommentSentiments({ forceRerun: true }).catch(e => console.error('[Sentiment] error:', e.message));

  await job.updateProgress(100);
  return { success: true, totalImported, numQuestions, message: `Successfully imported ${totalImported} records.` };
}

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

const importEndTermSemFacultyFeedbackData = async (req, res) => {
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
    return res.status(400).json({ message: 'Missing GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET in environment' });
  }

  try {
    const userRow = await findUserRowWithRefreshToken();
    if (!userRow || !userRow.refresh_token) {
      return res.status(400).json({ message: `No refresh token found for ${SERVICE_EMAIL}. Please ensure the account is linked.` });
    }

    const job = await enqueueFeedbackImport(req.user?.userId, userRow.refresh_token);

    return res.status(202).json({
      message:   'Feedback import job queued successfully',
      jobId:     job.id,
      statusUrl: `/feedback/import/job/${job.id}/status`,
    });
  } catch (e) {
    console.error('[Controller] Failed to enqueue feedback import:', e);
    return res.status(500).json({ message: 'Failed to queue import: ' + e.message });
  }
};

const getImportJobStatus = async (req, res) => {
  const { id } = req.params;
  if (!id) return res.status(400).json({ message: 'Job ID is required' });

  try {
    const job = await getImportJob(id);
    if (!job) return res.status(404).json({ message: `Job ${id} not found` });

    const state    = await job.getState();
    const progress = job.progress ?? 0;
    const response = { jobId: id, state, progress };

    if (state === 'completed') response.result = job.returnvalue;
    else if (state === 'failed') response.error = job.failedReason;

    return res.json(response);
  } catch (e) {
    console.error('[Controller] getImportJobStatus error:', e);
    return res.status(500).json({ message: 'Error fetching job status: ' + e.message });
  }
};

module.exports = {
  importEndTermSemFacultyFeedbackData,
  getImportJobStatus,
  runFeedbackImport,
};