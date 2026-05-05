// server/workers/certificatesWorker.js
// Run this process separately from your Express API server:
//   node certificatesWorker.js
//
// It consumes jobs from the 'certificate-generation' BullMQ queue,
// builds PDF certificates in the background, and writes the output file.
// The HTTP response to the client is 202 Accepted (job ID); the client
// polls GET /certificates/job/:id/status to learn when it is done.

'use strict';

const fs   = require('fs');
const path = require('path');

const { Worker }              = require('bullmq');
const { PDFDocument, TextAlignment } = require('pdf-lib');
const fontkit                 = require('fontkit');

const { redisConnection, QUEUE_NAME } = require('../queues/certificatesQueue');
const { cache, DEGREE_TEMPLATES }     = require('../service/resourceCache');
const StudentCertificates             = require('../models/StudentCertificates');
const { Op }                          = require('sequelize');

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------
const OUTPUT_DIR   = '/opt/View/AcademicPlanning/server/generated_pdfs';
const BATCH_SIZE   = 25;   // students fetched from DB per round-trip
const MAX_STUDENTS = 100;  // hard cap — queue multiple jobs for larger sets

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Format a date string / Date object → "Month Dayth, Year" */
const formatDate = (dateInput) => {
  if (!dateInput) return 'N/A';
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (isNaN(d.getTime())) return 'N/A';

  const months = ["January","February","March","April","May","June",
                  "July","August","September","October","November","December"];
  const month = months[d.getMonth()];
  const day   = d.getDate();
  const year  = d.getFullYear();

  const ordinal = (n) => {
    if (n > 3 && n < 21) return 'th';
    switch (n % 10) {
      case 1: return 'st';
      case 2: return 'nd';
      case 3: return 'rd';
      default: return 'th';
    }
  };
  return `${month} ${day}${ordinal(day)}, ${year}`;
};

/**
 * Builds one PDF page for a single student by stamping fields onto a copy
 * of the template. Returns the filled pdf-lib PDFDocument.
 *
 * Fonts are already embedded via the cached Buffers; only embed-per-doc
 * is unavoidable due to how pdf-lib works, but template *bytes* are cached.
 *
 * @param {object}   student      - Sequelize model instance
 * @param {Buffer}   templateBytes - raw template PDF bytes (cached)
 * @param {object}   fontBuffers  - { regular, italic, bold, boldItalic } Buffers
 * @returns {Promise<PDFDocument>}
 */
async function buildStudentPage(student, templateBytes, fontBuffers) {
  const pdf = await PDFDocument.load(templateBytes, { ignoreEncryption: true });
  pdf.registerFontkit(fontkit);

  // Embed fonts sequentially to avoid concurrent memory spikes
  const regular    = await pdf.embedFont(fontBuffers.regular);
  const italic     = await pdf.embedFont(fontBuffers.italic);
  const bold       = await pdf.embedFont(fontBuffers.bold);
  const boldItalic = await pdf.embedFont(fontBuffers.boldItalic);

  const form = pdf.getForm();

  const upperGender  = student.Gender ? student.Gender.toUpperCase() : '';
  const genderValue  = upperGender === 'MALE' ? 'He' : (upperGender === 'FEMALE' ? 'She' : (student.Gender || 'N/A'));
  const gender2Value = genderValue === 'She' ? 'her' : (genderValue === 'He' ? 'his' : '');
  const dateValue    = formatDate(student.Date);

  const fields = [
    { label: 'Name',         value: student.Name        || 'N/A', font: bold,       fontSize: 28, centered: true  },
    { label: 'Rank',         value: student.Rank        || 'N/A', font: boldItalic, fontSize: 28, centered: true  },
    { label: 'Semester',     value: student.Semester    || 'N/A', font: boldItalic, fontSize: 28, centered: true  },
    { label: 'AcademicYear', value: student.AcademicYear|| 'N/A', font: boldItalic, fontSize: 28, centered: false },
    { label: 'Gender',       value: genderValue,                  font: italic,     fontSize: 18, centered: false },
    { label: 'Gender 2',     value: gender2Value,                 font: italic,     fontSize: 18, centered: false },
    { label: 'Date',         value: dateValue,                    font: boldItalic, fontSize: 7,  centered: false },
  ];

  for (const f of fields) {
    try {
      const field = form.getTextField(f.label);
      field.setText(f.value);
      field.setFontSize(f.fontSize);
      if (f.centered) field.setAlignment(TextAlignment.Center);
      field.updateAppearances(f.font);
    } catch (e) {
      console.warn(`[Worker] Field "${f.label}" not found — skipping. (${e.message})`);
    }
  }

  form.flatten();
  return pdf;
}

// ---------------------------------------------------------------------------
// Core job processor
// ---------------------------------------------------------------------------

/**
 * Processes one BullMQ job.
 * @param {import('bullmq').Job} job
 */
async function processJob(job) {
  const { studentIds, userId } = job.data;

  if (!Array.isArray(studentIds) || studentIds.length === 0) {
    throw new Error('studentIds must be a non-empty array');
  }
  if (studentIds.length > MAX_STUDENTS) {
    throw new Error(`Batch too large: max ${MAX_STUDENTS} students per job`);
  }

  const ids = studentIds.map(Number).filter(n => !isNaN(n));

  // -------------------------------------------------------------------------
  // 1. Fetch students from DB in batches to avoid huge memory footprint
  // -------------------------------------------------------------------------
  const allStudents = [];
  for (let i = 0; i < ids.length; i += BATCH_SIZE) {
    const batchIds = ids.slice(i, i + BATCH_SIZE);
    const batch    = await StudentCertificates.findAll({
      where:      { id: { [Op.in]: batchIds } },
      attributes: ['id','Name','Rank','Semester','AcademicYear','Gender','Date','Degree'],
    });
    allStudents.push(...batch);
  }

  if (!allStudents.length) {
    throw new Error('No students found for the provided IDs');
  }

  // -------------------------------------------------------------------------
  // 2. Group by Degree (hash-map — O(n), no repeated lookups)
  // -------------------------------------------------------------------------
  /** @type {Map<string, object[]>} */
  const degreeGroups = new Map();
  for (const s of allStudents) {
    const deg = s.Degree || 'Unknown';
    if (!degreeGroups.has(deg)) degreeGroups.set(deg, []);
    degreeGroups.get(deg).push(s);
  }

  // -------------------------------------------------------------------------
  // 3. Build merged PDF
  // -------------------------------------------------------------------------
  const finalDoc        = await PDFDocument.create();
  const fontBuffers     = cache.getFonts();
  const unsupportedDegs = [];
  let   hasPages        = false;
  let   processed       = 0;
  const total           = allStudents.length;

  // *** Process SEQUENTIALLY — one student at a time ***
  // This is the critical memory fix: we never hold more than one
  // per-student PDFDocument in memory at once. After copyPages() the
  // per-student doc becomes unreachable and can be GC'd.
  for (const [degree, group] of degreeGroups) {
    const templateBytes = cache.getTemplate(degree);
    if (!templateBytes) {
      unsupportedDegs.push(degree);
      console.warn(`[Worker] No template for degree: ${degree}`);
      continue;
    }

    for (const student of group) {
      // Build one page — sequential, never parallel
      const pageDoc = await buildStudentPage(student, templateBytes, fontBuffers);
      const [copied] = await finalDoc.copyPages(pageDoc, [0]);
      finalDoc.addPage(copied);
      hasPages = true;
      processed++;
      // Emit {processed, total} for the X/Y progress banner
      await job.updateProgress({ processed, total });
      // pageDoc is now unreachable; GC will reclaim it
    }
  }

  if (!hasPages) {
    const msg = unsupportedDegs.length > 0
      ? `No certificate templates found for: ${unsupportedDegs.join(', ')}. Please contact the administrator.`
      : 'No valid students found for PDF generation';
    throw new Error(msg);
  }

  // -------------------------------------------------------------------------
  // 4. Write output file
  // -------------------------------------------------------------------------
  if (!fs.existsSync(OUTPUT_DIR)) {
    fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  }

  const filename   = `certificates_job${job.id}_${Date.now()}.pdf`;
  const outputPath = path.join(OUTPUT_DIR, filename);
  const pdfBytes   = await finalDoc.save();
  fs.writeFileSync(outputPath, pdfBytes);

  console.info(`[Worker] Job ${job.id} complete — ${allStudents.length} certificates → ${outputPath}`);

  // Return value is stored in job.returnvalue and exposed via the status endpoint
  return {
    path: `/generated_pdfs/${filename}`,
    count: allStudents.length,
    unsupportedDegrees: unsupportedDegs,
    message: unsupportedDegs.length
      ? `Certificates generated. Note: missing templates for: ${unsupportedDegs.join(', ')}`
      : 'Certificates generated successfully',
  };
}

// ---------------------------------------------------------------------------
// Worker bootstrap
// ---------------------------------------------------------------------------

// Worker bootstrap — NO preWarm (lazy load saves ~6MB at startup)

const worker = new Worker(QUEUE_NAME, processJob, {
  connection: redisConnection,
  concurrency: 1, // one job at a time to stay within 500MB RAM
});

worker.on('completed', (job, result) => {
  console.info(`[Worker] Job ${job.id} completed for user ${job.data.userId ?? 'unknown'}.`);
});

worker.on('failed', (job, err) => {
  console.error(`[Worker] Job ${job?.id} failed: ${err.message}`);
});

worker.on('error', (err) => {
  console.error('[Worker] Unhandled worker error:', err);
});

console.info('[Worker] Certificate generation worker started and listening for jobs…');

// Graceful shutdown
const shutdown = async (signal) => {
  console.info(`[Worker] ${signal} received — shutting down gracefully…`);
  await worker.close();
  await redisConnection.quit();
  process.exit(0);
};
process.on('SIGINT',  () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));