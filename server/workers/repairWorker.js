// server/workers/repairWorker.js
const { Worker } = require('bullmq');
const repairService = require('../service/repairService');
require('dotenv').config();

const connection = {
  host: process.env.REDIS_HOST || 'localhost',
  port: parseInt(process.env.REDIS_PORT || '6379'),
  password: process.env.REDIS_PASSWORD || undefined,
};

const repairWorker = new Worker('repairQueue', async (job) => {
  console.log(`[RepairWorker] Starting repair job ${job.id}...`);
  
  if (job.name === 'repairSpecializationMapping') {
    const result = await repairService.repairSpecializationMapping();
    console.log(`[RepairWorker] Job ${job.id} finished. Repaired ${result.repairedCount} rows.`);
    return result;
  }

  if (job.name === 'generateRepairReport') {
    const result = await repairService.generateAndSaveReport();
    console.log(`[RepairWorker] Job ${job.id} finished. Report generated: ${result.fileName}`);
    return result;
  }
  
}, { connection });

repairWorker.on('completed', (job) => {
  console.log(`[RepairWorker] Job ${job.id} COMPLETED.`);
});

repairWorker.on('failed', (job, err) => {
  console.error(`[RepairWorker] Job ${job.id} FAILED:`, err);
});

console.log('BullMQ Repair Worker started');

module.exports = repairWorker;
