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
  console.error('[PlanningQueue Redis] Connection error:', err.message);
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
 * Adds a job to the planning queue.
 * @param {string} type - job name / type (e.g. 'DEMAND_RUN', 'SECTIONING_RUN')
 * @param {object} payload - job data
 * @param {object} [opts] - override job options
 * @returns {Promise<import('bullmq').Job>}
 */
async function addPlanningJob(type, payload, opts = {}) {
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
  addPlanningJob,
};
