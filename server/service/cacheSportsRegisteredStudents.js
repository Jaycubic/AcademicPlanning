// server/service/cacheSportsRegisteredStudents.js
const cron = require('node-cron');
const { fn, col } = require('sequelize');
const SportsRegisteredStudents = require('../models/SportsRegisteredStudents');
const redisClient = require('../utils/redisClient'); // Use singleton
require('dotenv').config();
const logger = require('../utils/logger');

let isRunning = false;

async function cacheSportsRegisteredStudents() {
  if (isRunning) {
    logger.warn('Skipping cacheSportsRegisteredStudents run: Previous job still active.');
    return;
  }
  isRunning = true;

  try {
    logger.info('Caching sports registered students data...');

    const PAGE_SIZE = 100;
    // Total Count
    const totalCount = await SportsRegisteredStudents.count();
    await redisClient.setEx('totalSportsRegisteredStudentsCount', 3600, JSON.stringify({ total: totalCount }));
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
    await redisClient.setEx('sportsCourseCounts', 3600, JSON.stringify(formattedSportsCourseCounts));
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
      await redisClient.setEx(`sportsRegisteredStudents:page:${page}`, 3600, JSON.stringify(records));
      logger.info({ page, count: records.length }, 'Cached sportsRegisteredStudents page');

    }
    await redisClient.setEx('totalPagesSportsRegisteredStudents', 3600, totalPages.toString());
    logger.info({ totalPages }, 'Cached totalPagesSportsRegisteredStudents');
  } catch (error) {
    logger.error(error, 'Error in cacheSportsRegisteredStudents');
  } finally {
    isRunning = false;
  }
}


function startCronJob() {
  logger.info('Cron job started: Caching sports registered students data every 10 minutes.');

  cron.schedule('*/10 * * * *', cacheSportsRegisteredStudents);
  cacheSportsRegisteredStudents(); // Run immediately on start
}

module.exports = startCronJob;
module.exports.cacheSportsRegisteredStudents = cacheSportsRegisteredStudents; // Export for manual trigger