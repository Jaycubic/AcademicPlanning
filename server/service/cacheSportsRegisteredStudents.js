// server/service/cacheSportsRegisteredStudents.js
const cron = require('node-cron');
const { fn, col } = require('sequelize');
const SportsRegisteredStudents = require('../models/SportsRegisteredStudents');
const redis = require('redis');
require('dotenv').config();
const logger = require('../utils/logger');


const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});

redisClient.on('error', (err) => logger.error(err, 'Redis Client Error'));
redisClient.connect();


async function cacheSportsRegisteredStudents() {
  try {
    logger.info('Caching sports registered students data...');

    const PAGE_SIZE = 100;
    // Total Count
    const totalCount = await SportsRegisteredStudents.count();
    await redisClient.setEx('totalSportsRegisteredStudentsCount', 600, JSON.stringify({ total: totalCount }));
    logger.info({ total: totalCount }, 'Cached totalSportsRegisteredStudentsCount');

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
    logger.info({ count: formattedSportsCourseCounts.length }, 'Cached sportsCourseCounts');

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
      logger.info({ page, count: records.length }, 'Cached sportsRegisteredStudents page');

    }
    await redisClient.setEx('totalPagesSportsRegisteredStudents', 600, totalPages.toString());
    logger.info({ totalPages }, 'Cached totalPagesSportsRegisteredStudents');
  } catch (error) {
    logger.error(error, 'Error in cacheSportsRegisteredStudents');
  }
}


function startCronJob() {
  logger.info('Cron job started: Caching sports registered students data every 5 seconds.');

  cron.schedule('*/5 * * * * *', cacheSportsRegisteredStudents);
  cacheSportsRegisteredStudents(); // Run immediately on start
}

module.exports = startCronJob;
module.exports.cacheSportsRegisteredStudents = cacheSportsRegisteredStudents; // Export for manual trigger