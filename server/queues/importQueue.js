// server/queues/importQueue.js
const { Queue } = require('bullmq');
require('dotenv').config();

const connection = {
  host: process.env.REDIS_HOST || 'localhost',
  port: parseInt(process.env.REDIS_PORT || '6379'),
  password: process.env.REDIS_PASSWORD || undefined,
};

const importQueue = new Queue('importQueue', { connection });

console.log('BullMQ Import Queue initialized');

module.exports = importQueue;
