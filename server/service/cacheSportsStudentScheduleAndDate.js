// server/service/cacheSportsStudentScheduleAndDate.js
const cron = require('node-cron');
const { fn, col } = require('sequelize');
const SportsStudentScheduleAndDate = require('../models/SportsStudentScheduleAndDate');
const redis = require('redis');
require('dotenv').config();

const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});

redisClient.on('error', (err) => console.error('Redis Client Error:', err));
redisClient.connect();

async function cacheSportsStudentScheduleAndDate() {
  try {
    console.log('Caching sports student schedule and date data...');
    // Pagination settings
    const PAGE_SIZE = 100;
    // Total Count
    const totalCount = await SportsStudentScheduleAndDate.count();
    await redisClient.setEx('totalSportsStudentScheduleAndDateCount', 600, JSON.stringify({ total: totalCount }));
    console.log('Cached totalSportsStudentScheduleAndDateCount:', { total: totalCount });
    // Example aggregate: Sports Course Counts
    const sportsCourseCounts = await SportsStudentScheduleAndDate.findAll({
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
      const records = await SportsStudentScheduleAndDate.findAll({
        limit: PAGE_SIZE,
        offset,
        order: [['id', 'ASC']],
        raw: true,
      });
      await redisClient.setEx(`sportsStudentScheduleAndDate:page:${page}`, 600, JSON.stringify(records));
      console.log(`Cached sportsStudentScheduleAndDate page ${page}:`, { count: records.length });
    }
    await redisClient.setEx('totalPagesSportsStudentScheduleAndDate', 600, totalPages.toString());
    console.log('Cached totalPagesSportsStudentScheduleAndDate:', totalPages);
  } catch (error) {
    console.error('Error in cacheSportsStudentScheduleAndDate:', error);
  }
}

function startCronJob() {
  console.log('Cron job started: Caching sports student schedule and date data every 5 seconds.');
  // node-cron supports an optional seconds field as the first field.
  // Use '*/5 * * * * *' to run every 5 seconds.
  cron.schedule('*/5 * * * * *', cacheSportsStudentScheduleAndDate);
  cacheSportsStudentScheduleAndDate(); // Run immediately on start
}

module.exports = startCronJob;