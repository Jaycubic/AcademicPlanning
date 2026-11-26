// server/controllers/certificatesController.js
// Lean HTTP handlers. All heavy PDF work is delegated to certificatesWorker.js
// via BullMQ so the Express server is never blocked.
//
// New endpoints added vs original:
//   GET  /certificates/job/:id/status  → poll job progress / result
//
// Changed endpoint:
//   POST /certificates/generate  → returns 202 + { jobId } instead of a PDF URL
//   Client polls the status endpoint until state === 'completed', then uses
//   result.path to download the generated PDF.

'use strict';

const { Op, QueryTypes } = require('sequelize');
const sequelize          = require('../../../config/connection');
const StudentCertificates = require('../../../models/StudentCertificates');
const { google }          = require('googleapis');
const { OAuth2Client }    = require('google-auth-library');

const { enqueueGeneration, getJob } = require('../../../queues/certificatesQueue');
const { DEGREE_TEMPLATES }          = require('../../../service/resourceCache');

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------
const MAX_STUDENTS_PER_REQUEST = 100; // matches worker hard cap
const IMPORT_BATCH_SIZE        = 500; // rows per bulkCreate batch
const PAGE_LIMIT               = 100;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Fetch the refresh_token for the service account email from the DB. */
async function getRefreshToken() {
  const sql = `
    SELECT refresh_token FROM app.users
    WHERE email = :email AND refresh_token IS NOT NULL
    ORDER BY id DESC LIMIT 1
  `;
  const rows = await sequelize.query(sql, {
    replacements: { email: 'sandeep.yadav@flame.edu.in' },
    type: QueryTypes.SELECT,
  });
  return rows.length ? rows[0].refresh_token : null;
}

// ---------------------------------------------------------------------------
// Handler: Import certificate data from Google Sheets
// ---------------------------------------------------------------------------
const importCertificatesData = async (req, res) => {
  // --- Validate env ---
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
    return res.status(400).json({ message: 'Missing GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET in environment' });
  }

  // --- Auth ---
  const refreshToken = await getRefreshToken();
  if (!refreshToken) {
    return res.status(400).json({ message: 'No refresh_token found for the service account' });
  }

  const oAuth2Client = new OAuth2Client(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
  );
  oAuth2Client.setCredentials({ refresh_token: refreshToken });

  try {
    await oAuth2Client.getAccessToken();
  } catch (e) {
    return res.status(400).json({ message: `Failed to refresh Google credentials: ${e.message}` });
  }

  // --- Fetch sheet ---
  // Only fetch the columns we actually need (A:J) instead of A:Z to reduce
  // payload size.
  const sheets = google.sheets({ version: 'v4', auth: oAuth2Client });
  let values;
  try {
    const result = await sheets.spreadsheets.values.get({
      spreadsheetId: '1xEXmdzQXYjnxtqgs8hmmcw6o_RNZWdaKkh3w8FUSINI',
      range: 'DeanCertificates!A:J', // narrowed from A:Z
    });
    values = result.data.values;
  } catch (e) {
    return res.status(400).json({ message: `Failed to fetch Google Sheet: ${e.message}` });
  }

  if (!values || values.length < 2) {
    return res.status(400).json({ message: 'Sheet is empty or has no data rows' });
  }

  // --- Parse headers ---
  const headers = values[0].map(h => h.trim());
  const col     = Object.fromEntries(headers.map((h, i) => [h, i]));

  const required = ['Student Num','Gender','Name','Degree','Rank','AcademicYear','Semester','Dean','Designation','Date'];
  const missing  = required.filter(c => col[c] === undefined);
  if (missing.length) {
    return res.status(400).json({ message: `Missing required columns: ${missing.join(', ')}` });
  }

  // --- Transform rows ---
  const dataRows = values.slice(1);
  const records  = [];

  for (const row of dataRows) {
    // Skip entirely blank rows
    if (!row || !row.some(c => c && String(c).trim())) continue;

    const get = (header) => {
      const v = row[col[header]];
      return (v === undefined || v === null) ? '' : String(v).trim();
    };

    let dateStr = null;
    const rawDate = get('Date');
    if (rawDate) {
      // Manual parse "May 15th, 2026" -> "2026-05-15"
      // This avoids new Date() timezone shifts entirely.
      const months = { jan:1, feb:2, mar:3, apr:4, may:5, jun:6, jul:7, aug:8, sep:9, oct:10, nov:11, dec:12 };
      const cleaned = rawDate.replace(/(\d+)(st|nd|rd|th)/gi, '$1').replace(/,/g, '');
      const p = cleaned.split(/\s+/); // ["May", "15", "2026"]
      if (p.length === 3) {
        const m = months[p[0].toLowerCase().slice(0,3)];
        const d = parseInt(p[1]);
        const y = parseInt(p[2]);
        if (m && !isNaN(d) && !isNaN(y)) {
          dateStr = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        }
      }
      // Fallback for YYYY-MM-DD
      if (!dateStr && /^\d{4}-\d{2}-\d{2}/.test(rawDate)) {
        dateStr = rawDate.slice(0, 10);
      }
    }

    records.push({
      StudentNum:   get('Student Num') || null,
      Name:         get('Name')        || null,
      Gender:       get('Gender')      || null,
      Degree:       get('Degree')      || null,
      Rank:         get('Rank')        || null,
      AcademicYear: get('AcademicYear')|| null,
      Semester:     get('Semester')    || null,
      Dean:         get('Dean')        || null,
      Design:       get('Designation') || null,
      Date:         dateStr,
    });
  }

  if (!records.length) {
    return res.status(400).json({ message: 'No valid records found in the sheet' });
  }

  // --- Sync to DB using a transaction with bulk operations ---
  try {
    await sequelize.transaction(async (t) => {
      // 1. Wipe existing rows in one DELETE statement
      await StudentCertificates.destroy({ where: {}, transaction: t });

      // 2. Insert in chunks to avoid huge single INSERT payloads
      for (let i = 0; i < records.length; i += IMPORT_BATCH_SIZE) {
        const chunk = records.slice(i, i + IMPORT_BATCH_SIZE);
        await StudentCertificates.bulkCreate(chunk, { transaction: t });
      }
    });

    return res.status(200).json({
      success: true,
      message: `Successfully imported ${records.length} records.`,
    });
  } catch (e) {
    console.error('[Controller] Import transaction failed:', e);
    return res.status(500).json({ message: `DB sync failed: ${e.message}` });
  }
};

// ---------------------------------------------------------------------------
// Handler: List certificates (paginated + search + filters)
// ---------------------------------------------------------------------------
const getCertificates = async (req, res) => {
  try {
    const { page = 1, search = '', degree = '', date = '' } = req.query;
    const offset = (Math.max(1, Number(page)) - 1) * PAGE_LIMIT;
    const where  = buildWhere(search, degree, date);

    // Run data query and filter-option queries in parallel
    const [certificates, uniqueDegreesRaw, uniqueDatesRaw] = await Promise.all([
      StudentCertificates.findAll({ where, limit: PAGE_LIMIT, offset, order: [['id', 'ASC']] }),
      StudentCertificates.findAll({
        attributes: [[sequelize.fn('DISTINCT', sequelize.col('Degree')), 'Degree']],
        where: { Degree: { [Op.not]: null } },
        order: [['Degree', 'ASC']],
      }),
      StudentCertificates.findAll({
        attributes: [[sequelize.fn('DISTINCT', sequelize.col('Date')), 'Date']],
        where: { Date: { [Op.not]: null } },
        order: [['Date', 'DESC']],
      }),
    ]);

    res.json({
      certificates,
      uniqueDegrees: uniqueDegreesRaw.map(d => d.Degree),
      uniqueDates:   uniqueDatesRaw.map(d => d.Date),
    });
  } catch (error) {
    console.error('[Controller] getCertificates error:', error);
    res.status(500).json({ message: 'Error fetching certificates: ' + error.message });
  }
};

// ---------------------------------------------------------------------------
// Handler: Total count (for pagination)
// ---------------------------------------------------------------------------
const getTotalCount = async (req, res) => {
  try {
    const { search = '', degree = '', date = '' } = req.query;
    const count = await StudentCertificates.count({ where: buildWhere(search, degree, date) });
    res.json({ count });
  } catch (error) {
    console.error('[Controller] getTotalCount error:', error);
    res.status(500).json({ message: 'Error fetching total count: ' + error.message });
  }
};

// ---------------------------------------------------------------------------
// Handler: Unique degrees
// ---------------------------------------------------------------------------
const getUniqueDegrees = async (req, res) => {
  try {
    const rows = await StudentCertificates.findAll({
      attributes: [[sequelize.fn('DISTINCT', sequelize.col('Degree')), 'Degree']],
      where: { Degree: { [Op.not]: null } },
      order: [['Degree', 'ASC']],
    });
    res.json(rows.map(d => d.Degree));
  } catch (error) {
    console.error('[Controller] getUniqueDegrees error:', error);
    res.status(500).json({ message: 'Error fetching unique degrees: ' + error.message });
  }
};

// ---------------------------------------------------------------------------
// Handler: Trigger certificate generation → enqueue and return 202
// ---------------------------------------------------------------------------
const triggerCertificateGeneration = async (req, res) => {
  const { studentIds } = req.body;

  // --- Input validation ---
  if (!Array.isArray(studentIds) || studentIds.length === 0) {
    return res.status(400).json({ message: 'studentIds must be a non-empty array' });
  }
  if (studentIds.length > MAX_STUDENTS_PER_REQUEST) {
    return res.status(400).json({
      message: `Too many students in one request. Maximum allowed: ${MAX_STUDENTS_PER_REQUEST}`,
    });
  }

  const ids = studentIds.map(Number).filter(n => !isNaN(n));
  if (ids.length !== studentIds.length) {
    return res.status(400).json({ message: 'All student IDs must be valid numbers' });
  }

  // --- Validate that at least one student has a supported degree ---
  // (quick DB check before we enqueue — avoids pointless jobs)
  const sampleDegrees = await StudentCertificates.findAll({
    where:      { id: { [Op.in]: ids } },
    attributes: ['Degree'],
    group:      ['Degree'],
  });
  const hasSupported = sampleDegrees.some(d => DEGREE_TEMPLATES[d.Degree]);
  if (!hasSupported) {
    return res.status(400).json({
      message: 'None of the selected students have a supported certificate template. Please contact the administrator.',
    });
  }

  // --- Enqueue ---
  try {
    const job = await enqueueGeneration(ids, req.user?.userId);
    return res.status(202).json({
      message: 'Certificate generation queued successfully',
      jobId:   job.id,
      statusUrl: `/certificates/job/${job.id}/status`,
    });
  } catch (e) {
    console.error('[Controller] Failed to enqueue generation job:', e);
    return res.status(500).json({ message: 'Failed to queue certificate generation: ' + e.message });
  }
};

// ---------------------------------------------------------------------------
// Handler: Poll job status  GET /certificates/job/:id/status
// ---------------------------------------------------------------------------
const getJobStatus = async (req, res) => {
  const { id } = req.params;
  if (!id) return res.status(400).json({ message: 'Job ID is required' });

  try {
    const job = await getJob(id);
    if (!job) return res.status(404).json({ message: `Job ${id} not found` });

    const state    = await job.getState();   // 'waiting' | 'active' | 'completed' | 'failed'
    const progress = job.progress ?? 0;

    const response = { jobId: id, state, progress };

    if (state === 'completed') {
      response.result = job.returnvalue; // { path, count, message, unsupportedDegrees }
    } else if (state === 'failed') {
      response.error = job.failedReason;
    }

    return res.json(response);
  } catch (e) {
    console.error('[Controller] getJobStatus error:', e);
    return res.status(500).json({ message: 'Error fetching job status: ' + e.message });
  }
};

// ---------------------------------------------------------------------------
// Internal: Build Sequelize WHERE clause (shared by list + count handlers)
// ---------------------------------------------------------------------------
function buildWhere(search, degree, date) {
  const where = {};

  if (search) {
    where[Op.or] = [
      { Name:         { [Op.like]: `%${search}%` } },
      { StudentNum:   { [Op.like]: `%${search}%` } },
      { Degree:       { [Op.like]: `%${search}%` } },
      { AcademicYear: { [Op.like]: `%${search}%` } },
      { Semester:     { [Op.like]: `%${search}%` } },
      { Gender:       { [Op.like]: `%${search}%` } },
      { Rank:         { [Op.like]: `%${search}%` } },
    ];
  }
  if (degree) where.Degree = degree;
  if (date)   where.Date   = date;

  return where;
}

// ---------------------------------------------------------------------------
// Handler: Cancel job  DELETE /certificates/job/:id
// ---------------------------------------------------------------------------
const cancelJob = async (req, res) => {
  const { id } = req.params;
  if (!id) return res.status(400).json({ message: 'Job ID is required' });
  try {
    const job = await getJob(id);
    if (!job) return res.status(404).json({ message: `Job ${id} not found` });
    const state = await job.getState();
    // Only cancel if still in queue — can't abort an already-running worker process,
    // but we can remove it from the queue before it starts.
    if (state === 'waiting' || state === 'delayed') {
      await job.remove();
      return res.json({ message: `Job ${id} cancelled successfully` });
    }
    // For active jobs we mark as failed so the worker discards the result
    if (state === 'active') {
      await job.moveToFailed(new Error('Cancelled by user'), true);
      return res.json({ message: `Job ${id} marked as cancelled` });
    }
    return res.json({ message: `Job ${id} is already in state: ${state}` });
  } catch (e) {
    console.error('[Controller] cancelJob error:', e);
    return res.status(500).json({ message: 'Error cancelling job: ' + e.message });
  }
};

// ---------------------------------------------------------------------------
// Exports
// ---------------------------------------------------------------------------
module.exports = {
  importCertificatesData,
  triggerCertificateGeneration,
  getJobStatus,
  cancelJob,
  getCertificates,
  getTotalCount,
  getUniqueDegrees,
};