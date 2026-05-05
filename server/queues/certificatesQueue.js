// server/queues/certificatesQueue.js
// Defines the BullMQ queue and the shared ioredis connection.
// Both the controller (producer) and the worker (consumer) import from here
// so they always talk to the same Redis instance and queue name.

'use strict';

const { Queue } = require('bullmq');
const Redis     = require('ioredis');

// ---------------------------------------------------------------------------
// Redis connection
// Keeping maxRetriesPerRequest: null is required by BullMQ.
// ---------------------------------------------------------------------------
const redisConnection = new Redis({
  host: process.env.REDIS_HOST || '127.0.0.1',
  port: parseInt(process.env.REDIS_PORT || '6379', 10),
  password: process.env.REDIS_PASSWORD || undefined,
  maxRetriesPerRequest: null,
  enableReadyCheck: false,
});

redisConnection.on('error', (err) => {
  console.error('[Redis] Connection error:', err.message);
});

// ---------------------------------------------------------------------------
// Queue
// ---------------------------------------------------------------------------
const QUEUE_NAME = 'certificate-generation';

const certificateQueue = new Queue(QUEUE_NAME, {
  connection: redisConnection,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: 'exponential', delay: 5_000 },
    removeOnComplete: { count: 200 }, // keep last 200 completed job records
    removeOnFail:     { count: 100 }, // keep last 100 failed job records
  },
});

// ---------------------------------------------------------------------------
// Helper: enqueue a certificate generation job and return the job object.
// @param {number[]} studentIds
// @param {number|undefined} userId
// @returns {Promise<import('bullmq').Job>}
// ---------------------------------------------------------------------------
async function enqueueGeneration(studentIds, userId) {
  return certificateQueue.add(
    'generate',
    { studentIds, userId },
    { priority: 1 },
  );
}

// ---------------------------------------------------------------------------
// Helper: fetch a job by ID (used by the status endpoint).
// @param {string} jobId
// @returns {Promise<import('bullmq').Job | null>}
// ---------------------------------------------------------------------------
async function getJob(jobId) {
  return certificateQueue.getJob(jobId);
}

module.exports = {
  redisConnection,
  certificateQueue,
  QUEUE_NAME,
  enqueueGeneration,
  getJob,
};