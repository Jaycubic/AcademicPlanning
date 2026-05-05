'use strict';

const fs   = require('fs');
const path = require('path');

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
const DB_BATCH      = 25;    // students fetched per DB query
const MAX_STUDENTS  = 100;
const MEM_THRESHOLD = 380 * 1024 * 1024; // 380 MB heap — pause before 500 MB limit
const GC_PAUSE_MS   = 500;               // ms to sleep after each degree so GC can run

// Redis checkpoint key helpers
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
  const n = d.getDate();
  const ord = n > 3 && n < 21 ? 'th'
    : ['th','st','nd','rd'][n % 10] ?? 'th';
  return `${MONTHS[d.getMonth()]} ${n}${ord}, ${d.getFullYear()}`;
}

// ---------------------------------------------------------------------------
// Build ONE student page — sequential font embeds to keep spikes low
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
// RAM is freed after this function returns (degDoc goes out of scope)
// ---------------------------------------------------------------------------
async function processDegreeToFile(jobId, degree, students, templateBytes, fonts) {
  const degDoc = await PDFDocument.create();

  for (const student of students) {
    const pageDoc = await buildStudentPage(student, templateBytes, fonts);
    const [copied] = await degDoc.copyPages(pageDoc, [0]);
    degDoc.addPage(copied);
    // pageDoc → unreachable → eligible for GC
  }

  if (!fs.existsSync(OUTPUT_DIR)) fs.mkdirSync(OUTPUT_DIR, { recursive: true });

  const safeName = degree.replace(/[^a-zA-Z0-9]/g, '_').slice(0, 40);
  const tmpPath  = path.join(OUTPUT_DIR, `_tmp_job${jobId}_${safeName}_${Date.now()}.pdf`);
  fs.writeFileSync(tmpPath, await degDoc.save());
  return tmpPath;
  // degDoc goes out of scope here → GC reclaims it
}

// ---------------------------------------------------------------------------
// Merge all degree files → single final PDF (one degree loaded at a time)
// ---------------------------------------------------------------------------
async function mergeTempFiles(filePaths) {
  const final = await PDFDocument.create();

  for (const fp of filePaths) {
    if (!fs.existsSync(fp)) { console.warn(`[Worker] Temp file missing: ${fp}`); continue; }

    const bytes  = fs.readFileSync(fp);
    const degDoc = await PDFDocument.load(bytes);
    const count  = degDoc.getPageCount();
    const copied = await final.copyPages(degDoc, Array.from({ length: count }, (_, i) => i));
    copied.forEach(p => final.addPage(p));

    // degDoc + bytes → unreachable after this iteration
    try { fs.unlinkSync(fp); } catch (_) {}
    console.info(`[Worker] Merged ${count} page(s) from ${path.basename(fp)}`);
  }

  return final;
}

// ---------------------------------------------------------------------------
// Memory pressure guard — pause until heap drops below threshold
// ---------------------------------------------------------------------------
async function waitForMemory() {
  let heapUsed = process.memoryUsage().heapUsed;
  if (heapUsed < MEM_THRESHOLD) return;

  console.warn(`[Worker] Heap ${Math.round(heapUsed / 1024 / 1024)}MB — pausing for GC…`);
  // Give the GC a few rounds
  for (let i = 0; i < 5; i++) {
    await new Promise(r => setTimeout(r, GC_PAUSE_MS));
    if (global.gc) global.gc();
    heapUsed = process.memoryUsage().heapUsed;
    if (heapUsed < MEM_THRESHOLD) break;
  }
  console.info(`[Worker] Heap after GC: ${Math.round(heapUsed / 1024 / 1024)}MB`);
}

// ---------------------------------------------------------------------------
// Core job processor
// ---------------------------------------------------------------------------
async function processJob(job) {
  const jobId = job.id;
  console.info(`[Worker] Job ${jobId} started`);

  const { studentIds } = job.data;
  if (!Array.isArray(studentIds) || !studentIds.length)
    throw new Error('studentIds must be a non-empty array');
  if (studentIds.length > MAX_STUDENTS)
    throw new Error(`Too many students (max ${MAX_STUDENTS} per job)`);

  const ids = studentIds.map(Number).filter(n => !isNaN(n));

  // ── 1. Fetch students from DB in small batches ──────────────────────────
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

  const total      = allStudents.length;
  const degreeList = [...degreeGroups.keys()];
  const fonts      = cache.getFonts();
  const unsupported = [];
  let   processed  = 0;

  // ── 3. Resume checkpoint: load previously-completed degrees from Redis ──
  const savedList = await redisConnection.get(KEY_DEGLIST(jobId));
  const done      = new Set();

  if (savedList) {
    for (const deg of JSON.parse(savedList)) {
      const fp = await redisConnection.get(KEY_DEG(jobId, deg));
      if (fp && fs.existsSync(fp)) {
        done.add(deg);
        processed += degreeGroups.get(deg)?.length ?? 0;
        console.info(`[Worker] Resume: skipping "${deg}" (already on disk)`);
      }
    }
  } else {
    await redisConnection.setex(KEY_DEGLIST(jobId), KEY_TTL, JSON.stringify(degreeList));
  }

  await job.updateProgress({ processed, total });

  // ── 4. Process each degree: sequential, one at a time ──────────────────
  for (const [degree, students] of degreeGroups) {
    if (done.has(degree)) continue; // already checkpointed

    const templateBytes = cache.getTemplate(degree);
    if (!templateBytes) {
      unsupported.push(degree);
      console.warn(`[Worker] No template for "${degree}"`);
      continue;
    }

    console.info(`[Worker] Degree "${degree}" — ${students.length} student(s)`);

    // Memory guard before starting a new degree
    await waitForMemory();

    const tmpPath = await processDegreeToFile(jobId, degree, students, templateBytes, fonts);

    // Checkpoint: store temp file path in Redis
    await redisConnection.setex(KEY_DEG(jobId, degree), KEY_TTL, tmpPath);

    processed += students.length;
    await job.updateProgress({ processed, total });

    // Brief pause → GC runs, heap drops, OS reclaims pages
    await new Promise(r => setTimeout(r, GC_PAUSE_MS));
    console.info(`[Worker] Heap after degree: ${Math.round(process.memoryUsage().heapUsed / 1024 / 1024)}MB`);
  }

  // ── 5. Collect all temp files (from Redis, in original degree order) ────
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

  // ── 6. Merge degree files into one final PDF (one file at a time) ───────
  console.info(`[Worker] Merging ${tempFiles.length} degree file(s)…`);
  await waitForMemory();
  const finalDoc = await mergeTempFiles(tempFiles);

  // ── 7. Write final PDF to disk ──────────────────────────────────────────
  const filename   = `certificates_job${jobId}_${Date.now()}.pdf`;
  const outputPath = path.join(OUTPUT_DIR, filename);
  fs.writeFileSync(outputPath, await finalDoc.save());

  // ── 8. Clean up Redis keys ───────────────────────────────────────────────
  await cleanRedis(jobId, degreeList);

  await job.updateProgress({ processed: total, total });
  console.info(`[Worker] Job ${jobId} complete → ${outputPath}`);

  return {
    path:               `/generated_pdfs/${filename}`,
    count:              total,
    unsupportedDegrees: unsupported,
    message: unsupported.length
      ? `Done. Missing templates for: ${unsupported.join(', ')}`
      : 'Certificates generated successfully',
  };
}

async function cleanRedis(jobId, degreeList) {
  const keys = [KEY_DEGLIST(jobId), ...degreeList.map(d => KEY_DEG(jobId, d))];
  if (keys.length) await redisConnection.del(...keys);
}

// ---------------------------------------------------------------------------
// Worker bootstrap
// ---------------------------------------------------------------------------
const worker = new Worker(QUEUE_NAME, processJob, {
  connection:  redisConnection,
  concurrency: 1,
  lockDuration: 600_000, // 10-minute lock — allow slow jobs to finish
});

worker.on('completed', job => console.info(`[Worker] Job ${job.id} completed`));
worker.on('failed',    (job, err) => console.error(`[Worker] Job ${job?.id} failed: ${err.message}`));
worker.on('error',     err => console.error('[Worker] Error:', err));

console.info('[Worker] Certificate worker started (checkpoint mode)');

const shutdown = async (signal) => {
  console.info(`[Worker] ${signal} — shutting down…`);
  await worker.close();
  process.exit(0);
};
process.on('SIGINT',  () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));