// server/service/cacheSportsRegisteredStudents.js
const cron = require('node-cron');
const { fn, col } = require('sequelize');
const SportsRegisteredStudents = require('../models/SportsRegisteredStudents');
const redis = require('redis');
require('dotenv').config();

const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});

redisClient.on('error', (err) => console.error('Redis Client Error:', err));
redisClient.connect();

async function cacheSportsRegisteredStudents() {
  try {
    console.log('Caching sports registered students data...');
    const PAGE_SIZE = 100;
    // Total Count
    const totalCount = await SportsRegisteredStudents.count();
    await redisClient.setEx('totalSportsRegisteredStudentsCount', 600, JSON.stringify({ total: totalCount }));
    console.log('Cached totalSportsRegisteredStudentsCount:', { total: totalCount });
    // Example aggregate: Sports Course Counts
    const sportsCourseCounts = await SportsRegisteredStudents.findAll({
      attributes: ['sports_course', [fn('COUNT', col('sports_course')), 'count']],
      group: ['sports_course'],
      order: [['sports_course', 'ASC']],
      raw: true,
    });
    const formattedSportsCourseCounts = sportsCourseCounts.map(item => ({
      sports_course: item.sports_course,
      count: parseInt(item.count),
    }));
    await redisClient.setEx('sportsCourseCounts', 600, JSON.stringify(formattedSportsCourseCounts));
    console.log('Cached sportsCourseCounts:', { count: formattedSportsCourseCounts.length });
    // Paginated Caching for All Records
    const totalPages = Math.ceil(totalCount / PAGE_SIZE);
    for (let page = 1; page <= totalPages; page++) {
      const offset = (page - 1) * PAGE_SIZE;
      const records = await SportsRegisteredStudents.findAll({
        limit: PAGE_SIZE,
        offset,
        order: [['stu_num', 'ASC']],
        raw: true,
      });
      await redisClient.setEx(`sportsRegisteredStudents:page:${page}`, 600, JSON.stringify(records));
      console.log(`Cached sportsRegisteredStudents page ${page}:`, { count: records.length });
    }
    await redisClient.setEx('totalPagesSportsRegisteredStudents', 600, totalPages.toString());
    console.log('Cached totalPagesSportsRegisteredStudents:', totalPages);
  } catch (error) {
    console.error('Error in cacheSportsRegisteredStudents:', error);
  }
}

function startCronJob() {
  console.log('Cron job started: Caching sports registered students data every 5 seconds.');
  cron.schedule('*/5 * * * * *', cacheSportsRegisteredStudents);
  cacheSportsRegisteredStudents(); // Run immediately on start
}

module.exports = startCronJob;
module.exports.cacheSportsRegisteredStudents = cacheSportsRegisteredStudents; // Export for manual trigger