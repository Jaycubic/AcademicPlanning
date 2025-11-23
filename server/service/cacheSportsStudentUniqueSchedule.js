// server/service/cacheSportsStudentUniqueSchedule.js
const cron = require('node-cron');
const { fn, col } = require('sequelize');
const SportsStudentUniqueSchedule = require('../models/SportsStudentUniqueSchedule');
const redis = require('redis');
require('dotenv').config();

const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});

redisClient.on('error', (err) => console.error('Redis Client Error:', err));
redisClient.connect();

async function cacheSportsStudentUniqueSchedule() {
  try {
    console.log('Caching sports student unique schedule data...');
    // Since unique table is small, PAGE_SIZE can be larger or cache all
    const PAGE_SIZE = 100;
    // Total Count
    const totalCount = await SportsStudentUniqueSchedule.count();
    await redisClient.setEx('totalSportsStudentUniqueScheduleCount', 600, JSON.stringify({ total: totalCount }));
    console.log('Cached totalSportsStudentUniqueScheduleCount:', { total: totalCount });
    // Example aggregate: Sports Course Counts
    const sportsCourseCounts = await SportsStudentUniqueSchedule.findAll({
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
      const records = await SportsStudentUniqueSchedule.findAll({
        limit: PAGE_SIZE,
        offset,
        order: [['stu_num', 'ASC']],
        raw: true,
      });
      await redisClient.setEx(`sportsStudentUniqueSchedule:page:${page}`, 600, JSON.stringify(records));
      console.log(`Cached sportsStudentUniqueSchedule page ${page}:`, { count: records.length });
    }
    await redisClient.setEx('totalPagesSportsStudentUniqueSchedule', 600, totalPages.toString());
    console.log('Cached totalPagesSportsStudentUniqueSchedule:', totalPages);
  } catch (error) {
    console.error('Error in cacheSportsStudentUniqueSchedule:', error);
  }
}

function startCronJob() {
  console.log('Cron job started: Caching sports student unique schedule data every 5 seconds.');
  // node-cron supports an optional seconds field as the first field.
  // Use '*/5 * * * * *' to run every 5 seconds.
  cron.schedule('*/5 * * * * *', cacheSportsStudentUniqueSchedule);
  cacheSportsStudentUniqueSchedule(); // Run immediately on start
}

module.exports = startCronJob;