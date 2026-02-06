// server/queues/repairQueue.js
const { Queue } = require('bullmq');
require('dotenv').config();

const connection = {
  host: process.env.REDIS_HOST || 'localhost',
  port: parseInt(process.env.REDIS_PORT || '6379'),
  password: process.env.REDIS_PASSWORD || undefined,
};

const repairQueue = new Queue('repairQueue', { connection });

console.log('BullMQ Repair Queue initialized');

module.exports = repairQueue;
