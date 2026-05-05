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
const pLimit                  = require('p-limit'); // npm i p-limit@3

const { redisConnection, QUEUE_NAME } = require('../queues/certificatesQueue');
const { cache, DEGREE_TEMPLATES }     = require('../service/resourceCache');
const StudentCertificates             = require('../models/StudentCertificates');
const { Op }                          = require('sequelize');

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------
const OUTPUT_DIR   = '/opt/View/StudentTrackingSystem/server/generated_pdfs';
const BATCH_SIZE   = 50;   // students fetched from DB at a time
const CONCURRENCY  = 2;    // parallel PDF page builds per batch (CPU-bound guard)
const MAX_STUDENTS = 500;  // hard request limit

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
  const pdf = await PDFDocument.load(templateBytes);
  pdf.registerFontkit(fontkit);

  // Embed fonts into this document instance (pdf-lib requires this per-doc)
  const [regular, italic, bold, boldItalic] = await Promise.all([
    pdf.embedFont(fontBuffers.regular),
    pdf.embedFont(fontBuffers.italic),
    pdf.embedFont(fontBuffers.bold),
    pdf.embedFont(fontBuffers.boldItalic),
  ]);

  const form = pdf.getForm();

  // --- Computed display values ---
  const upperGender  = student.Gender ? student.Gender.toUpperCase() : '';
  const genderValue  = upperGender === 'MALE' ? 'He' : (upperGender === 'FEMALE' ? 'She' : (student.Gender || 'N/A'));
  const gender2Value = genderValue === 'She' ? 'her' : (genderValue === 'He' ? 'his' : '');
  const dateValue    = formatDate(student.Date);

  // --- Field definitions ---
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
      // Field may not exist in some templates — log and continue
      console.warn(`[Worker] Field "${f.label}" missing in template for degree. Skipping. (${e.message})`);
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
  const fontBuffers     = cache.getFonts();       // cached read
  const unsupportedDegs = [];
  let   hasPages        = false;
  const limit           = pLimit(CONCURRENCY);    // cap concurrent builds

  for (const [degree, group] of degreeGroups) {
    const templateBytes = cache.getTemplate(degree); // cached read
    if (!templateBytes) {
      unsupportedDegs.push(degree);
      console.warn(`[Worker] No template for degree: ${degree}`);
      continue;
    }

    // Build pages for this degree's students with controlled concurrency
    const pageDocs = await Promise.all(
      group.map(student =>
        limit(() => buildStudentPage(student, templateBytes, fontBuffers))
      )
    );

    // Copy pages into the final document
    for (const pageDoc of pageDocs) {
      const [copied] = await finalDoc.copyPages(pageDoc, [0]);
      finalDoc.addPage(copied);
      hasPages = true;
    }

    // Update job progress
    const processed = allStudents.indexOf(group[group.length - 1]) + 1;
    await job.updateProgress(Math.floor((processed / allStudents.length) * 100));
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

// Pre-warm the resource cache before accepting jobs
cache.preWarm();

const worker = new Worker(QUEUE_NAME, processJob, {
  connection: redisConnection,
  concurrency: 3, // how many jobs this worker processes simultaneously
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