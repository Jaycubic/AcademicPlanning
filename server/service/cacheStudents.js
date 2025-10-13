// server/cron/cacheStudents.js
const cron = require('node-cron');
const { fn, col } = require('sequelize');
const StudentsMajorMinor = require('../models/StudentsMajorMinor');
const redis = require('redis');
require('dotenv').config();

const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});

redisClient.on('error', (err) => console.error('Redis Client Error:', err));
redisClient.connect();

async function cacheStudents() {
  try {
    console.log('Caching students data...');

    // Pagination settings
    const PAGE_SIZE = 100;

    // Total Student Count
    const totalCount = await StudentsMajorMinor.count();
    await redisClient.setEx('totalStudentsCount', 600, JSON.stringify({ total: totalCount }));
    console.log('Cached totalStudentsCount:', { total: totalCount });

    // Batch Counts (aggregate example)
    const batchCounts = await StudentsMajorMinor.findAll({
      attributes: ['batch', [fn('COUNT', col('batch')), 'count']],
      group: ['batch'],
      order: [['batch', 'ASC']],
      raw: true,
    });
    const formattedBatchCounts = batchCounts.map(item => ({
      batch: item.batch,
      count: parseInt(item.count),
    }));
    await redisClient.setEx('batchCounts', 600, JSON.stringify(formattedBatchCounts));
    console.log('Cached batchCounts:', { count: formattedBatchCounts.length });

    // Major Counts (aggregate example)
    const majorCounts = await StudentsMajorMinor.findAll({
      attributes: ['major', [fn('COUNT', col('major')), 'count']],
      group: ['major'],
      order: [[fn('COUNT', col('major')), 'DESC']],
      raw: true,
    });
    const formattedMajorCounts = majorCounts.map(item => ({
      major: item.major || 'Unknown',
      count: parseInt(item.count),
    }));
    await redisClient.setEx('majorCounts', 600, JSON.stringify(formattedMajorCounts));
    console.log('Cached majorCounts:', { count: formattedMajorCounts.length });

    // Similar aggregates for minor and degree if needed can be added here

    // Paginated Caching for All Students
    const totalPages = Math.ceil(totalCount / PAGE_SIZE);
    for (let page = 1; page <= totalPages; page++) {
      const offset = (page - 1) * PAGE_SIZE;
      const students = await StudentsMajorMinor.findAll({
        limit: PAGE_SIZE,
        offset,
        order: [['id', 'ASC']],
        raw: true,
      });
      await redisClient.setEx(`students:page:${page}`, 600, JSON.stringify(students));
      console.log(`Cached students page ${page}:`, { count: students.length });
    }

    await redisClient.setEx('totalPages', 600, totalPages.toString());
    console.log('Cached totalPages:', totalPages);

  } catch (error) {
    console.error('Error in cacheStudents:', error);
  }
}

function startCronJob() {
  console.log('Cron job started: Caching students data every 5 seconds.');
  // Run every 5 seconds using node-cron expression
  cron.schedule('*/5 * * * * *', cacheStudents);
  cacheStudents(); // Run immediately on start
}

module.exports = startCronJob;