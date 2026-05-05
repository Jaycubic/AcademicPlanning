// server/workers/certificatesWorker.js
//
// ARCHITECTURE CHANGE: processDegreeToFile() is GONE.
//
// Each degree is now handled by a FORKED child process (degreeWorker.js).
// When the child exits, the OS reclaims its entire heap instantly.
// The main BullMQ worker never accumulates per-degree memory — it only
// coordinates forks and merges temp files via pdfunite.
//
//  Main Worker (BullMQ)
//       │
//       ├─ fork() → degreeWorker.js  [Degree A]   exits → RSS = 0
//       ├─ fork() → degreeWorker.js  [Degree B]   exits → RSS = 0
//       └─ fork() → degreeWorker.js  [Degree C]   exits → RSS = 0
//            │
//            └─ pdfunite [A.pdf] [B.pdf] [C.pdf] → final.pdf   (disk only)

'use strict';

const fs            = require('fs');
const path          = require('path');
const { fork }      = require('child_process');
const { execFile }  = require('child_process');
const { promisify } = require('util');

const execFileAsync = promisify(execFile);

const { Worker } = require('bullmq');
const { Op }     = require('sequelize');

const { redisConnection, QUEUE_NAME } = require('../queues/certificatesQueue');
const { cache }                       = require('../service/resourceCache');
const StudentCertificates             = require('../models/StudentCertificates');

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------
const OUTPUT_DIR      = '/opt/View/AcademicPlanning/server/generated_pdfs';
const DEGREE_WORKER   = path.resolve(__dirname, 'degreeWorker.js');
const DB_BATCH        = 25;
const MAX_STUDENTS    = 100;
const FORK_TIMEOUT_MS = 6 * 60 * 1000; // 6 min hard limit per child
const GC_YIELD_MS     = 100;            // yield between forks so event loop breathes

// Redis checkpoint helpers
const KEY_DEGLIST = (jid)      => `cert:${jid}:deglist`;
const KEY_DEG     = (jid, deg) => `cert:${jid}:deg:${Buffer.from(String(deg)).toString('base64')}`;
const KEY_TTL     = 3600;

// ---------------------------------------------------------------------------
// Fork one degree into degreeWorker.js
//
// Data flow: parent → child via IPC message (not env vars — env is limited
// to ~2 MB and cannot carry binary data; IPC handles arbitrary JSON).
//
// @param {string}   degree
// @param {object[]} students       plain row objects (Sequelize wrapper stripped)
// @param {number[]} templateBytes  IPC-safe array from cache.getTemplateForIPC()
// @param {object}   fontBuffers    IPC-safe { regular, italic, bold, boldItalic }
// @param {string}   outputPath
// @returns {Promise<string>}       resolves with outputPath on success
// ---------------------------------------------------------------------------
function forkDegree(degree, students, templateBytes, fontBuffers, outputPath) {
  return new Promise((resolve, reject) => {
    // fork() = isolated V8 process; its heap is 100% independent of ours
    const child = fork(DEGREE_WORKER, [], {
      env:    { PATH: process.env.PATH, NODE_ENV: process.env.NODE_ENV || 'production' },
      silent: false, // child stdout/stderr flows into parent logs
    });

    // Hard timeout — kills the child if it hangs on a corrupt template etc.
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`DegreeWorker timed out for degree: "${degree}"`));
    }, FORK_TIMEOUT_MS);

    child.on('message', (msg) => {
      clearTimeout(timer);
      if (msg?.type === 'DONE')  return resolve(msg.path);
      if (msg?.type === 'ERROR') return reject(new Error(`DegreeWorker error for "${degree}": ${msg.message}`));
    });

    child.on('error', (err) => {
      clearTimeout(timer);
      reject(new Error(`Fork error for "${degree}": ${err.message}`));
    });

    child.on('exit', (code, signal) => {
      clearTimeout(timer);
      // A non-zero exit without a prior message means the child crashed
      if (code !== 0 && signal) {
        reject(new Error(`DegreeWorker killed by signal ${signal} for "${degree}"`));
      }
    });

    // Send the work payload.  process.nextTick ensures the child's IPC
    // listener is registered before the message arrives.
    process.nextTick(() => {
      child.send({
        type: 'START',
        payload: { degree, students, templateBytes, fontBuffers, outputPath },
      });
    });
  });
}

// ---------------------------------------------------------------------------
// Merge temp files on disk via pdfunite (heap stays completely flat)
// ---------------------------------------------------------------------------
async function mergeWithPdfUnite(tempFiles, outputPath) {
  try {
    await execFileAsync('which', ['pdfunite']);
  } catch (_) {
    console.warn('[Worker] pdfunite not found — falling back to multi-file mode.');
    console.warn('[Worker] Install with: sudo apt install -y poppler-utils');
    return { merged: false };
  }

  await execFileAsync('pdfunite', [...tempFiles, outputPath], {
    maxBuffer: 10 * 1024 * 1024,
    timeout:   300_000,
  });

  for (const fp of tempFiles) {
    try { fs.unlinkSync(fp); } catch (_) {}
  }

  console.info(`[Worker] pdfunite merged ${tempFiles.length} file(s) → ${path.basename(outputPath)}`);
  return { merged: true };
}

// ---------------------------------------------------------------------------
// Clean Redis checkpoint keys
// ---------------------------------------------------------------------------
async function cleanRedis(jobId, degreeList) {
  const keys = [KEY_DEGLIST(jobId), ...degreeList.map(d => KEY_DEG(jobId, d))];
  if (keys.length) await redisConnection.del(...keys);
}

// ---------------------------------------------------------------------------
// Core job processor
// ---------------------------------------------------------------------------
async function processJob(job) {
  const jobId = job.id;
  console.info(`[Worker] Job ${jobId} started  heap=${Math.round(process.memoryUsage().heapUsed / 1024 / 1024)}MB`);

  const { studentIds } = job.data;
  if (!Array.isArray(studentIds) || !studentIds.length)
    throw new Error('studentIds must be a non-empty array');
  if (studentIds.length > MAX_STUDENTS)
    throw new Error(`Too many students (max ${MAX_STUDENTS} per job)`);

  const ids = studentIds.map(Number).filter(n => !isNaN(n));

  // ── 1. Fetch students in small DB batches ────────────────────────────────
  const allStudents = [];
  for (let i = 0; i < ids.length; i += DB_BATCH) {
    const batch = await StudentCertificates.findAll({
      where:      { id: { [Op.in]: ids.slice(i, i + DB_BATCH) } },
      attributes: ['id','Name','Rank','Semester','AcademicYear','Gender','Date','Degree'],
      raw:        true, // plain objects — no Sequelize wrapper overhead in IPC payload
    });
    allStudents.push(...batch);
  }
  if (!allStudents.length) throw new Error('No students found for the provided IDs');

  // ── 2. Group by Degree
  // Data structure: Map preserves insertion order and gives O(1) has/get.
  /** @type {Map<string, object[]>} */
  const degreeGroups = new Map();
  for (const s of allStudents) {
    const d = s.Degree || 'Unknown';
    if (!degreeGroups.has(d)) degreeGroups.set(d, []);
    degreeGroups.get(d).push(s);
  }

  const total      = allStudents.length;
  const degreeList = [...degreeGroups.keys()];
  const unsupported = [];
  let processed    = 0;

  // ── 3. Pre-fetch IPC-safe fonts ONCE (outside degree loop) ──────────────
  // plain number[] arrays, safe for process.send(); computed once, reused
  // for every fork — no redundant serialisation.
  const fontBuffers = cache.getFontsForIPC();

  // ── 4. Resume from Redis checkpoint ─────────────────────────────────────
  const savedList = await redisConnection.get(KEY_DEGLIST(jobId));
  /** @type {Set<string>} */
  const done = new Set();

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

  if (!fs.existsSync(OUTPUT_DIR)) fs.mkdirSync(OUTPUT_DIR, { recursive: true });

  // ── 5. Fork one child per degree (sequentially) ──────────────────────────
  for (const [degree, students] of degreeGroups) {
    if (done.has(degree)) continue;

    // O(1) Map lookup in resourceCache
    const templateBytes = cache.getTemplateForIPC(degree);
    if (!templateBytes) {
      unsupported.push(degree);
      console.warn(`[Worker] No template for "${degree}"`);
      continue;
    }

    const safeName = degree.replace(/[^a-zA-Z0-9]/g, '_').slice(0, 40);
    const tmpPath  = path.join(OUTPUT_DIR, `_tmp_job${jobId}_${safeName}_${Date.now()}.pdf`);

    console.info(`[Worker] Forking child for "${degree}" — ${students.length} student(s)  heap=${Math.round(process.memoryUsage().heapUsed / 1024 / 1024)}MB`);

    try {
      await forkDegree(degree, students, templateBytes, fontBuffers, tmpPath);
    } catch (forkErr) {
      // One degree failing should not abort the whole job
      console.error(`[Worker] Fork failed for "${degree}": ${forkErr.message}`);
      unsupported.push(degree);
      continue;
    }

    // Child has exited — its entire heap is gone.
    // Log main-process heap to confirm it stayed flat.
    console.info(`[Worker] Child exited for "${degree}"  parent heap=${Math.round(process.memoryUsage().heapUsed / 1024 / 1024)}MB`);

    await redisConnection.setex(KEY_DEG(jobId, degree), KEY_TTL, tmpPath);
    processed += students.length;
    await job.updateProgress({ processed, total, stage: 'processing' });

    // Yield to event loop so BullMQ heartbeats can fire between forks
    await new Promise(r => setTimeout(r, GC_YIELD_MS));
  }

  // ── 6. Collect temp files in degree order ────────────────────────────────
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

  // ── 7. Merge on disk via pdfunite ────────────────────────────────────────
  await job.updateProgress({ processed: total, total, stage: 'merging' });

  const filename   = `certificates_job${jobId}_${Date.now()}.pdf`;
  const outputPath = path.join(OUTPUT_DIR, filename);

  let mergeResult;
  try {
    mergeResult = await mergeWithPdfUnite(tempFiles, outputPath);
  } catch (err) {
    await cleanRedis(jobId, degreeList);
    throw err;
  }

  // ── 8. Fallback: pdfunite not installed ──────────────────────────────────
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

  // ── 9. Clean up ──────────────────────────────────────────────────────────
  await cleanRedis(jobId, degreeList);
  await job.updateProgress({ processed: total, total, stage: 'done' });

  console.info(`[Worker] Job ${jobId} done → ${outputPath}  heap=${Math.round(process.memoryUsage().heapUsed / 1024 / 1024)}MB`);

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
// Worker bootstrap
// ---------------------------------------------------------------------------

// Pre-warm cache before the first job arrives
cache.preWarm();

const worker = new Worker(QUEUE_NAME, processJob, {
  connection:   redisConnection,
  concurrency:  1,         // one BullMQ job at a time; forks are sequential within
  lockDuration: 600_000,
});

worker.on('completed', job       => console.info(`[Worker] Job ${job.id} completed`));
worker.on('failed',    (job, err) => console.error(`[Worker] Job ${job?.id} failed: ${err.message}`));
worker.on('error',     err       => console.error('[Worker] Error:', err));

console.info('[Worker] Certificate worker started (child-process-per-degree mode)');

const shutdown = async (signal) => {
  console.info(`[Worker] ${signal} — shutting down…`);
  await worker.close();
  process.exit(0);
};
process.on('SIGINT',  () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));