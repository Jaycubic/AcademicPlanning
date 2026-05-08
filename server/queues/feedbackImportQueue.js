// feedbackImportQueue.js
// Shared BullMQ Queue + ioredis connection for the feedback import pipeline.
// Both the controller (producer) and the worker (consumer) import from here.

'use strict';

const { Queue } = require('bullmq');
const Redis     = require('ioredis');

// ---------------------------------------------------------------------------
// Redis connection
// maxRetriesPerRequest: null is required by BullMQ
// ---------------------------------------------------------------------------
const redisConnection = new Redis({
  host:                 process.env.REDIS_HOST     || '127.0.0.1',
  port:                 parseInt(process.env.REDIS_PORT || '6379', 10),
  password:             process.env.REDIS_PASSWORD || undefined,
  maxRetriesPerRequest: null,
  enableReadyCheck:     false,
});

redisConnection.on('error', (err) =>
  console.error('[FeedbackImport Redis] Connection error:', err.message)
);

// ---------------------------------------------------------------------------
// Queue
// ---------------------------------------------------------------------------
const QUEUE_NAME = 'feedback-import';

const feedbackImportQueue = new Queue(QUEUE_NAME, {
  connection: redisConnection,
  defaultJobOptions: {
    attempts:         3,
    backoff:          { type: 'exponential', delay: 10_000 },
    removeOnComplete: { count: 50 },
    removeOnFail:     { count: 50 },
  },
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Enqueue a feedback import job.
 * @param {number|undefined} userId
 * @param {string|undefined} refreshToken
 * @returns {Promise<import('bullmq').Job>}
 */
async function enqueueFeedbackImport(userId, refreshToken) {
  return feedbackImportQueue.add('import', { userId, refreshToken }, { priority: 1 });
}

/**
 * Fetch a job by ID (used by the status endpoint).
 * @param {string} jobId
 * @returns {Promise<import('bullmq').Job | null>}
 */
async function getImportJob(jobId) {
  return feedbackImportQueue.getJob(jobId);
}

module.exports = {
  redisConnection,
  feedbackImportQueue,
  QUEUE_NAME,
  enqueueFeedbackImport,
  getImportJob,
};