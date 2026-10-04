// server/workers/planningWorker.js
'use strict';

const { Worker } = require('bullmq');
const { redisConnection, QUEUE_NAME } = require('../queues/planningQueue');
const { handlers } = require('./planning/registry');

console.log('[PlanningWorker] Initializing planning worker...');

const planningWorker = new Worker(
  QUEUE_NAME,
  async (job) => {
    console.log(`[PlanningWorker] Starting job ${job.id} (type: ${job.name})`);
    const handler = handlers.get(job.name);
    if (!handler) {
      const msg = `No handler registered for planning job type "${job.name}"`;
      console.error(`[PlanningWorker] ${msg}`);
      throw new Error(msg);
    }
    return await handler(job);
  },
  {
    connection: redisConnection,
    concurrency: 1,
  }
);

planningWorker.on('completed', (job, result) => {
  console.log(`[PlanningWorker] Job ${job.id} (${job.name}) completed successfully`);
  if (global.io) {
    global.io.emit('planning:job', {
      jobId: job.id,
      type: job.name,
      state: 'completed',
      progress: 100,
      result,
      error: null,
    });
  }
});

planningWorker.on('failed', (job, err) => {
  console.error(`[PlanningWorker] Job ${job?.id} (${job?.name}) failed:`, err?.message || err);
  if (global.io) {
    global.io.emit('planning:job', {
      jobId: job?.id,
      type: job?.name,
      state: 'failed',
      progress: job?.progress || 0,
      result: null,
      error: err?.message || 'Job execution failed',
    });
  }
});

planningWorker.on('progress', (job, progress) => {
  if (global.io) {
    global.io.emit('planning:job', {
      jobId: job.id,
      type: job.name,
      state: 'progress',
      progress,
      result: null,
      error: null,
    });
  }
});

planningWorker.on('error', (err) => {
  console.error('[PlanningWorker] Worker error:', err.message);
});

module.exports = planningWorker;
