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
    lockDuration: 300000, // 5 minutes lock duration to prevent premature stall terminations
    lockRenewTime: 30000, // Renew lock every 30 seconds
    stalledInterval: 60000,
    maxStalledCount: 3,
  }
);

planningWorker.on('completed', (job, result) => {
  console.log(`[PlanningWorker] Job ${job.id} (${job.name}) completed successfully`);
  if (global.io) {
    const payload = {
      jobId: job.id,
      cycleId: job.data?.cycleId,
      type: job.name,
      state: 'completed',
      status: 'SUCCEEDED',
      progress: 100,
      result,
      error: null,
    };
    global.io.emit('planning:job', payload);
    global.io.emit('job:done', payload);
    global.io.emit('jobProgress', payload);
    global.io.emit('allocationProgress', payload);
  }
});

planningWorker.on('failed', (job, err) => {
  console.error(`[PlanningWorker] Job ${job?.id} (${job?.name}) failed:`, err?.message || err);
  if (global.io) {
    const payload = {
      jobId: job?.id,
      cycleId: job?.data?.cycleId,
      type: job?.name,
      state: 'failed',
      status: 'FAILED',
      progress: job?.progress || 0,
      result: null,
      error: err?.message || 'Job execution failed',
    };
    global.io.emit('planning:job', payload);
    global.io.emit('job:error', payload);
    global.io.emit('jobProgress', payload);
    global.io.emit('allocationProgress', payload);
  }
});

planningWorker.on('progress', (job, progress) => {
  if (global.io) {
    const clamped = typeof progress === 'number' ? Math.min(Math.max(Math.round(progress), 0), 100) : progress;
    const payload = {
      jobId: job.id,
      cycleId: job.data?.cycleId,
      type: job.name,
      state: 'progress',
      status: 'RUNNING',
      progress: clamped,
      result: null,
      error: null,
    };
    global.io.emit('planning:job', payload);
    global.io.emit('job:progress', payload);
    global.io.emit('jobProgress', payload);
    global.io.emit('allocationProgress', payload);
  }
});

planningWorker.on('error', (err) => {
  console.error('[PlanningWorker] Worker error:', err.message);
});

module.exports = planningWorker;
