// server/workers/certificatesWorker.js
// Key change vs previous version:
//   mergeTempFiles() (pdf-lib in-memory merge) is GONE.
//   Replaced by mergeWithPdfUnite() — a child_process.execFile call to the
//   system binary `pdfunite` (poppler-utils).  pdfunite reads and writes
//   files sequentially on disk; Node's heap never holds the final document.
//
// Install once on the server:
//   sudo apt install -y poppler-utils
//
// Everything else (degree-by-degree processing, Redis checkpointing,
// memory guard, GC pause) is unchanged.

'use strict';

const fs            = require('fs');
const path          = require('path');
const { execFile }  = require('child_process');
const { promisify } = require('util');

const execFileAsync = promisify(execFile);

const { Worker }                     = require('bullmq');
const { PDFDocument, TextAlignment } = require('pdf-lib');
const fontkit                        = require('fontkit');

const { redisConnection, QUEUE_NAME } = require('../queues/certificatesQueue');
const { cache }                       = require('../service/resourceCache');
const StudentCertificates             = require('../models/StudentCertificates');
const { Op }                          = require('sequelize');

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------
const OUTPUT_DIR    = '/opt/View/AcademicPlanning/server/generated_pdfs';
const DB_BATCH      = 25;
const MAX_STUDENTS  = 100;
const MEM_THRESHOLD = 380 * 1024 * 1024; // 380 MB — pause before Node OOMs
const GC_PAUSE_MS   = 500;

// Redis checkpoint keys
const KEY_DEGLIST = (jid)      => `cert:${jid}:deglist`;
const KEY_DEG     = (jid, deg) => `cert:${jid}:deg:${Buffer.from(deg).toString('base64')}`;
const KEY_TTL     = 3600; // 1 hour

// ---------------------------------------------------------------------------
// Date formatter
// ---------------------------------------------------------------------------
function formatDate(input) {
  if (!input) return 'N/A';
  const d = input instanceof Date ? input : new Date(input);
  if (isNaN(d.getTime())) return 'N/A';
  const MONTHS = ['January','February','March','April','May','June',
                  'July','August','September','October','November','December'];
  const n   = d.getDate();
  const ord = n > 3 && n < 21 ? 'th' : (['th','st','nd','rd'][n % 10] ?? 'th');
  return `${MONTHS[d.getMonth()]} ${n}${ord}, ${d.getFullYear()}`;
}

// ---------------------------------------------------------------------------
// Build ONE student page
// Sequential font embeds keep per-call heap spike small.
// ---------------------------------------------------------------------------
async function buildStudentPage(student, templateBytes, fonts) {
  const pdf = await PDFDocument.load(templateBytes, { ignoreEncryption: true });
  pdf.registerFontkit(fontkit);

  const regular    = await pdf.embedFont(fonts.regular);
  const italic     = await pdf.embedFont(fonts.italic);
  const bold       = await pdf.embedFont(fonts.bold);
  const boldItalic = await pdf.embedFont(fonts.boldItalic);

  const form = pdf.getForm();
  const ug   = (student.Gender || '').toUpperCase();
  const gv   = ug === 'MALE' ? 'He' : ug === 'FEMALE' ? 'She' : (student.Gender || 'N/A');
  const g2   = gv === 'She' ? 'her' : gv === 'He' ? 'his' : '';

  const FIELDS = [
    { label: 'Name',         value: student.Name         || 'N/A', font: bold,       size: 28, center: true  },
    { label: 'Rank',         value: student.Rank         || 'N/A', font: boldItalic, size: 28, center: true  },
    { label: 'Semester',     value: student.Semester     || 'N/A', font: boldItalic, size: 28, center: true  },
    { label: 'AcademicYear', value: student.AcademicYear || 'N/A', font: boldItalic, size: 28, center: false },
    { label: 'Gender',       value: gv,                             font: italic,     size: 18, center: false },
    { label: 'Gender 2',     value: g2,                             font: italic,     size: 18, center: false },
    { label: 'Date',         value: formatDate(student.Date),       font: boldItalic, size: 7,  center: false },
  ];

  for (const f of FIELDS) {
    try {
      const field = form.getTextField(f.label);
      field.setText(f.value);
      field.setFontSize(f.size);
      if (f.center) field.setAlignment(TextAlignment.Center);
      field.updateAppearances(f.font);
    } catch (_) { /* field absent in this template — skip */ }
  }

  form.flatten();
  return pdf;
}

// ---------------------------------------------------------------------------
// Process ONE degree → write temp PDF to disk → return file path
// degDoc goes out of scope on return → GC-eligible immediately.
// ---------------------------------------------------------------------------
async function processDegreeToFile(jobId, degree, students, templateBytes, fonts) {
  const degDoc = await PDFDocument.create();

  for (const student of students) {
    const pageDoc = await buildStudentPage(student, templateBytes, fonts);
    const [copied] = await degDoc.copyPages(pageDoc, [0]);
    degDoc.addPage(copied);
    // pageDoc → unreachable → GC-eligible
  }

  if (!fs.existsSync(OUTPUT_DIR)) fs.mkdirSync(OUTPUT_DIR, { recursive: true });

  const safeName = degree.replace(/[^a-zA-Z0-9]/g, '_').slice(0, 40);
  const tmpPath  = path.join(OUTPUT_DIR, `_tmp_job${jobId}_${safeName}_${Date.now()}.pdf`);
  fs.writeFileSync(tmpPath, await degDoc.save());
  return tmpPath;
  // degDoc goes out of scope → heap reclaimed
}

// ---------------------------------------------------------------------------
// ✅ THE FIX: Merge degree files on disk using pdfunite
//
// Why this is the right solution:
//   - pdfunite (poppler-utils) merges PDF files by reading each one
//     sequentially and writing directly to the output file on disk.
//   - Node's V8 heap is completely uninvolved — the final PDF is never
//     a JavaScript object at all.
//   - Peak RSS during merge ≈ size of ONE page, not size of ALL pages.
//
// Contrast with the old approach:
//   await finalDoc.copyPages(degDoc, [...])  ← entire document in JS heap
//   await finalDoc.save()                    ← second copy as Uint8Array
//   fs.writeFileSync(path, bytes)            ← third copy as Buffer
//   Peak heap ≈ 3× final PDF size
//
// Falls back gracefully if pdfunite is not installed:
//   returns { merged: false } → worker returns individual file paths instead.
// ---------------------------------------------------------------------------
async function mergeWithPdfUnite(tempFiles, outputPath) {
  // Check pdfunite is available
  try {
    await execFileAsync('which', ['pdfunite']);
  } catch (_) {
    console.warn('[Worker] pdfunite not found — falling back to multi-file mode.');
    console.warn('[Worker] Install with: sudo apt install -y poppler-utils');
    return { merged: false };
  }

  // pdfunite <file1> <file2> ... <output>
  await execFileAsync('pdfunite', [...tempFiles, outputPath], {
    maxBuffer: 10 * 1024 * 1024, // 10 MB stderr/stdout guard (pdfunite is silent on success)
    timeout:   300_000,           // 5-minute hard timeout
  });

  // Clean up temp files now that merge succeeded
  for (const fp of tempFiles) {
    try { fs.unlinkSync(fp); } catch (_) {}
  }

  console.info(`[Worker] pdfunite merged ${tempFiles.length} file(s) → ${path.basename(outputPath)}`);
  return { merged: true };
}

// ---------------------------------------------------------------------------
// Memory pressure guard
// ---------------------------------------------------------------------------
async function waitForMemory() {
  let heapUsed = process.memoryUsage().heapUsed;
  if (heapUsed < MEM_THRESHOLD) return;

  console.warn(`[Worker] Heap ${Math.round(heapUsed / 1024 / 1024)} MB — pausing for GC…`);
  for (let i = 0; i < 5; i++) {
    await new Promise(r => setTimeout(r, GC_PAUSE_MS));
    if (global.gc) global.gc();
    heapUsed = process.memoryUsage().heapUsed;
    if (heapUsed < MEM_THRESHOLD) break;
  }
  console.info(`[Worker] Heap after GC: ${Math.round(heapUsed / 1024 / 1024)} MB`);
}

// ---------------------------------------------------------------------------
// Core job processor
// ---------------------------------------------------------------------------
async function processJob(job) {
  const jobId = job.id;
  console.info(`[Worker] Job ${jobId} started  heap=${Math.round(process.memoryUsage().heapUsed/1024/1024)}MB`);

  const { studentIds } = job.data;
  if (!Array.isArray(studentIds) || !studentIds.length)
    throw new Error('studentIds must be a non-empty array');
  if (studentIds.length > MAX_STUDENTS)
    throw new Error(`Too many students (max ${MAX_STUDENTS} per job)`);

  const ids = studentIds.map(Number).filter(n => !isNaN(n));

  // ── 1. Fetch students in small DB batches ───────────────────────────────
  const allStudents = [];
  for (let i = 0; i < ids.length; i += DB_BATCH) {
    const batch = await StudentCertificates.findAll({
      where:      { id: { [Op.in]: ids.slice(i, i + DB_BATCH) } },
      attributes: ['id','Name','Rank','Semester','AcademicYear','Gender','Date','Degree'],
    });
    allStudents.push(...batch);
  }
  if (!allStudents.length) throw new Error('No students found for the provided IDs');

  // ── 2. Group by Degree ──────────────────────────────────────────────────
  const degreeGroups = new Map();
  for (const s of allStudents) {
    const d = s.Degree || 'Unknown';
    if (!degreeGroups.has(d)) degreeGroups.set(d, []);
    degreeGroups.get(d).push(s);
  }

  const total       = allStudents.length;
  const degreeList  = [...degreeGroups.keys()];
  const fonts       = cache.getFonts();
  const unsupported = [];
  let   processed   = 0;

  // ── 3. Resume checkpoint ────────────────────────────────────────────────
  const savedList = await redisConnection.get(KEY_DEGLIST(jobId));
  const done      = new Set();

  if (savedList) {
    for (const deg of JSON.parse(savedList)) {
      const fp = await redisConnection.get(KEY_DEG(jobId, deg));
      if (fp && fs.existsSync(fp)) {
        done.add(deg);
        processed += degreeGroups.get(deg)?.length ?? 0;
        console.info(`[Worker] Resume: skipping "${deg}" (temp file exists)`);
      }
    }
  } else {
    await redisConnection.setex(KEY_DEGLIST(jobId), KEY_TTL, JSON.stringify(degreeList));
  }

  await job.updateProgress({ processed, total, stage: 'processing' });

  // ── 4. Process each degree sequentially → disk ──────────────────────────
  for (const [degree, students] of degreeGroups) {
    if (done.has(degree)) continue;

    const templateBytes = cache.getTemplate(degree);
    if (!templateBytes) {
      unsupported.push(degree);
      console.warn(`[Worker] No template for "${degree}"`);
      continue;
    }

    console.info(`[Worker] "${degree}" — ${students.length} student(s)  heap=${Math.round(process.memoryUsage().heapUsed/1024/1024)}MB`);

    await waitForMemory();

    const tmpPath = await processDegreeToFile(jobId, degree, students, templateBytes, fonts);
    await redisConnection.setex(KEY_DEG(jobId, degree), KEY_TTL, tmpPath);

    processed += students.length;
    await job.updateProgress({ processed, total, stage: 'processing' });

    // Let GC collect degDoc from processDegreeToFile before next degree
    await new Promise(r => setTimeout(r, GC_PAUSE_MS));
    console.info(`[Worker] Heap after degree: ${Math.round(process.memoryUsage().heapUsed/1024/1024)}MB`);
  }

  // ── 5. Collect temp files in degree order ───────────────────────────────
  const tempFiles = [];
  for (const deg of degreeList) {
    const fp = await redisConnection.get(KEY_DEG(jobId, deg));
    if (fp && fs.existsSync(fp)) tempFiles.push(fp);
  }

  if (!tempFiles.length) {
    await cleanRedis(jobId, degreeList);
    throw new Error(
      unsupported.length
        ? `No templates found for: ${unsupported.join(', ')}`
        : 'No valid students for PDF generation'
    );
  }

  // ── 6. Disk-level merge via pdfunite — heap stays flat ──────────────────
  await job.updateProgress({ processed: total, total, stage: 'merging' });
  await waitForMemory();

  if (!fs.existsSync(OUTPUT_DIR)) fs.mkdirSync(OUTPUT_DIR, { recursive: true });

  const filename   = `certificates_job${jobId}_${Date.now()}.pdf`;
  const outputPath = path.join(OUTPUT_DIR, filename);

  let mergeResult;
  try {
    mergeResult = await mergeWithPdfUnite(tempFiles, outputPath);
  } catch (err) {
    await cleanRedis(jobId, degreeList);
    throw err; // propagate to BullMQ for retry
  }

  // ── 7. Fallback: pdfunite not installed → return individual files ────────
  if (!mergeResult.merged) {
    await cleanRedis(jobId, degreeList);
    await job.updateProgress({ processed: total, total, stage: 'done' });

    return {
      merged:             false,
      files:              tempFiles.map(fp => `/generated_pdfs/${path.basename(fp)}`),
      count:              total,
      unsupportedDegrees: unsupported,
      message: [
        `Returning ${tempFiles.length} separate PDF file(s) — pdfunite not installed.`,
        'Run: sudo apt install -y poppler-utils  to enable single-file output.',
        unsupported.length ? `Missing templates for: ${unsupported.join(', ')}` : '',
      ].filter(Boolean).join(' '),
    };
  }

  // ── 8. Clean up Redis keys ───────────────────────────────────────────────
  await cleanRedis(jobId, degreeList);
  await job.updateProgress({ processed: total, total, stage: 'done' });

  console.info(`[Worker] Job ${jobId} done → ${outputPath}  heap=${Math.round(process.memoryUsage().heapUsed/1024/1024)}MB`);

  return {
    merged:             true,
    path:               `/generated_pdfs/${filename}`,
    count:              total,
    unsupportedDegrees: unsupported,
    message: unsupported.length
      ? `Done. Missing templates for: ${unsupported.join(', ')}`
      : 'Certificates generated successfully',
  };
}

// ---------------------------------------------------------------------------
async function cleanRedis(jobId, degreeList) {
  const keys = [KEY_DEGLIST(jobId), ...degreeList.map(d => KEY_DEG(jobId, d))];
  if (keys.length) await redisConnection.del(...keys);
}

// ---------------------------------------------------------------------------
// Worker bootstrap
// ---------------------------------------------------------------------------
const worker = new Worker(QUEUE_NAME, processJob, {
  connection:   redisConnection,
  concurrency:  1,
  lockDuration: 600_000,
});

worker.on('completed', job       => console.info(`[Worker] Job ${job.id} completed`));
worker.on('failed',    (job, err) => console.error(`[Worker] Job ${job?.id} failed: ${err.message}`));
worker.on('error',     err       => console.error('[Worker] Error:', err));

console.info('[Worker] Certificate worker started (pdfunite disk-merge mode)');

const shutdown = async (signal) => {
  console.info(`[Worker] ${signal} — shutting down…`);
  await worker.close();
  process.exit(0);
};
process.on('SIGINT',  () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));