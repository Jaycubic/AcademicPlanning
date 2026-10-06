// server/queues/planningQueue.js
'use strict';

const { Queue } = require('bullmq');
const Redis = require('ioredis');

// Shared Redis connection for BullMQ
const redisConnection = new Redis({
  host: process.env.REDIS_HOST || '127.0.0.1',
  port: parseInt(process.env.REDIS_PORT || '6379', 10),
  password: process.env.REDIS_PASSWORD || undefined,
  maxRetriesPerRequest: null,
  enableReadyCheck: false,
});

redisConnection.on('error', (err) => {
  console.error('[PlanningQueue Redis] LOUD ERROR: Redis connection failed:', err.message);
});

redisConnection.ping().then(() => {
  console.log('[PlanningQueue Redis] Connected and healthy (PING ok)');
}).catch((err) => {
  console.error('[PlanningQueue Redis] LOUD ERROR: Redis connection failed on boot:', err.message);
});

const QUEUE_NAME = 'planning';

const planningQueue = new Queue(QUEUE_NAME, {
  connection: redisConnection,
  defaultJobOptions: {
    attempts: 1,
    removeOnComplete: { count: 500, age: 86400 },
    removeOnFail: { count: 200, age: 86400 },
  },
});

/**
 * Asserts that Redis queue is reachable, otherwise throws 503 QUEUE_DOWN.
 */
async function assertQueueUp() {
  try {
    const pong = await redisConnection.ping();
    if (pong === 'PONG') return true;
    throw new Error('Redis ping did not return PONG');
  } catch (err) {
    const error = new Error('Queue is unavailable (Redis offline)');
    error.status = 503;
    error.code = 'QUEUE_DOWN';
    throw error;
  }
}

/**
 * Adds a job to the planning queue.
 * @param {string} type - job name / type (e.g. 'DEMAND_RUN', 'SECTIONING_RUN')
 * @param {object} payload - job data
 * @param {object} [opts] - override job options
 * @returns {Promise<import('bullmq').Job>}
 */
async function addPlanningJob(type, payload, opts = {}) {
  await assertQueueUp();
  const defaultOpts = {
    attempts: 1,
    removeOnComplete: { count: 500, age: 86400 },
    removeOnFail: { count: 200, age: 86400 },
  };
  return planningQueue.add(type, payload, { ...defaultOpts, ...opts });
}

module.exports = {
  planningQueue,
  redisConnection,
  QUEUE_NAME,
  assertQueueUp,
  addPlanningJob,
};
