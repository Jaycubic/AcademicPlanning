// feedbackImportWorker.js
// Run as a separate process alongside the Express API:
//   node feedbackImportWorker.js
//
// Handles one import job at a time by delegating to the logic defined in
// importEndTermSemFacultyFeedbackController.js

'use strict';

const { Worker }      = require('bullmq');
const { redisConnection, QUEUE_NAME } = require('../queues/feedbackImportQueue');
const { runFeedbackImport } = require('../modules/feedback/controllers/importEndTermSemFacultyFeedbackController');

/**
 * Core job processor
 */
async function processJob(job) {
  console.info(`[Worker] Job ${job.id} started`);
  try {
    const result = await runFeedbackImport(job);
    console.info(`[Worker] Job ${job.id} complete — ${result.message}`);
    return result;
  } catch (err) {
    console.error(`[Worker] Job ${job.id} failed: ${err.message}`);
    throw err;
  }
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