// server/service/cacheFoundationCorePlanning.js
const cron = require('node-cron');
const { fn, col } = require('sequelize');
const FoundationCorePlanning = require('../models/FoundationCorePlanning');
const redisClient = require('../utils/redisClient'); // Use singleton
require('dotenv').config();
const logger = require('../utils/logger');

let isRunning = false;

async function cacheFoundationCorePlanning() {
  if (isRunning) {
    logger.warn('Skipping cacheFoundationCorePlanning run: Previous job still active.');
    return;
  }
  isRunning = true;

  try {
    logger.info('Caching foundation core planning data...');


    // Pagination settings
    const PAGE_SIZE = 100;

    // Total Count
    const totalCount = await FoundationCorePlanning.count();
    await redisClient.setEx('totalFoundationCorePlanningCount', 3600, JSON.stringify({ total: totalCount }));
    logger.info({ total: totalCount }, 'Cached totalFoundationCorePlanningCount');


    // Example aggregate: Academic Year Counts
    const academicYearCounts = await FoundationCorePlanning.findAll({
      attributes: ['academic_year', [fn('COUNT', col('academic_year')), 'count']],
      group: ['academic_year'],
      order: [['academic_year', 'ASC']],
      raw: true,
    });
    const formattedAcademicYearCounts = academicYearCounts.map(item => ({
      academic_year: item.academic_year,
      count: parseInt(item.count),
    }));
    await redisClient.setEx('foundationCorePlanningAcademicYearCounts', 3600, JSON.stringify(formattedAcademicYearCounts));
    logger.info({ count: formattedAcademicYearCounts.length }, 'Cached foundationCorePlanningAcademicYearCounts');


    // Similar aggregates can be added for other columns if needed

    // Paginated Caching for All Records
    const totalPages = Math.ceil(totalCount / PAGE_SIZE);
    for (let page = 1; page <= totalPages; page++) {
      const offset = (page - 1) * PAGE_SIZE;
      const records = await FoundationCorePlanning.findAll({
        limit: PAGE_SIZE,
        offset,
        order: [['id', 'ASC']],
        raw: true,
      });
      await redisClient.setEx(`foundationcoreplanning:page:${page}`, 3600, JSON.stringify(records));
      logger.info({ page, count: records.length }, 'Cached foundation core planning page');

    }

    await redisClient.setEx('totalPagesFoundationCorePlanning', 3600, totalPages.toString());
    console.log('Cached totalPagesFoundationCorePlanning:', totalPages);

  } catch (error) {
    console.error('Error in cacheFoundationCorePlanning:', error);
  } finally {
    isRunning = false;
  }
}

function startCronJob() {
  logger.info('Cron job started: Caching foundation core planning data every 10 minutes.');

  // Run every 10 minutes
  cron.schedule('*/10 * * * *', cacheFoundationCorePlanning);
  cacheFoundationCorePlanning(); // Run immediately on start
}

module.exports = startCronJob;