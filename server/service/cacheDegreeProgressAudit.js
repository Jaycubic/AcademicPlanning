// server/service/cacheDegreeProgressAudit.js
const cron = require('node-cron');
const { fn, col } = require('sequelize');
const DegreeProgressAudit = require('../models/DegreeProgressAudit');
const redis = require('redis');
require('dotenv').config();
const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});
redisClient.on('error', (err) => console.error('Redis Client Error:', err));
redisClient.connect();
async function cacheDegreeProgressAudit() {
  try {
    // console.log('Caching degree progress audit data...');
    // Pagination settings
    const PAGE_SIZE = 100;
    // Total Count
    const totalCount = await DegreeProgressAudit.count();
    await redisClient.setEx('totalDegreeProgressAuditCount', 3600, JSON.stringify({ total: totalCount }));
    // Aggregate: Enrollment Status Counts
    const enrollmentStatusCounts = await DegreeProgressAudit.findAll({
      attributes: ['enrollment_status', [fn('COUNT', col('enrollment_status')), 'count']],
      group: ['enrollment_status'],
      order: [['enrollment_status', 'ASC']],
      raw: true,
    });
    const formattedEnrollmentStatusCounts = enrollmentStatusCounts.map(item => ({
      enrollment_status: item.enrollment_status,
      count: parseInt(item.count),
    }));
    await redisClient.setEx('enrollmentStatusCounts', 3600, JSON.stringify(formattedEnrollmentStatusCounts));
    // Paginated Caching
    const totalPages = Math.ceil(totalCount / PAGE_SIZE);
    // Only cache first 10 pages automatically to save memory/time
    for (let page = 1; page <= Math.min(totalPages, 10); page++) {
      const offset = (page - 1) * PAGE_SIZE;
      const records = await DegreeProgressAudit.findAll({
        limit: PAGE_SIZE,
        offset,
        order: [['id', 'ASC']],
        raw: true,
        attributes: {
          exclude: ['updatedAt']
        }
      });
      await redisClient.setEx(`degreeprogressaudit:page:${page}`, 3600, JSON.stringify(records));
    }
    await redisClient.setEx('totalPagesDegreeProgressAudit', 3600, totalPages.toString());
    console.log(`Degree Progress Audit Cache Updated. Total Count: ${totalCount}`);
  } catch (error) {
    console.error('Error in cacheDegreeProgressAudit:', error);
  }
}
function startCronJob() {
  console.log('Cron job started: Caching degree progress audit data every 1 hour.');
  cron.schedule('0 * * * *', cacheDegreeProgressAudit);
  cacheDegreeProgressAudit(); // Run immediately
}
module.exports = startCronJob;
