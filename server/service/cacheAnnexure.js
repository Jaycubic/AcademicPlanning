// server/service/cacheAnnexure.js
const cron = require('node-cron');
const { fn, col } = require('sequelize');
const Annexure = require('../models/Annexure');
const redisClient = require('../utils/redisClient'); // Use singleton
require('dotenv').config();
const logger = require('../utils/logger');

let isRunning = false;

async function cacheAnnexure() {
  if (isRunning) {
    logger.warn('Skipping cacheAnnexure run: Previous job still active.');
    return;
  }
  isRunning = true;

  try {
    logger.info('Caching annexure data...');


    // Pagination settings
    const PAGE_SIZE = 100;

    // Total Count
    const totalCount = await Annexure.count();
    await redisClient.setEx('totalAnnexureCount', 3600, JSON.stringify({ total: totalCount }));
    logger.info({ total: totalCount }, 'Cached totalAnnexureCount');


    // Example aggregate: Academic Year Counts
    const academicYearCounts = await Annexure.findAll({
      attributes: ['academic_year', [fn('COUNT', col('academic_year')), 'count']],
      group: ['academic_year'],
      order: [['academic_year', 'ASC']],
      raw: true,
    });
    const formattedAcademicYearCounts = academicYearCounts.map(item => ({
      academic_year: item.academic_year,
      count: parseInt(item.count),
    }));
    await redisClient.setEx('academicYearCounts', 3600, JSON.stringify(formattedAcademicYearCounts));
    logger.info({ count: formattedAcademicYearCounts.length }, 'Cached academicYearCounts');


    // Similar aggregates can be added for other columns if needed

    // Paginated Caching for All Records
    const totalPages = Math.ceil(totalCount / PAGE_SIZE);
    for (let page = 1; page <= totalPages; page++) {
      const offset = (page - 1) * PAGE_SIZE;
      const records = await Annexure.findAll({
        limit: PAGE_SIZE,
        offset,
        order: [['id', 'ASC']],
        raw: true,
      });
      await redisClient.setEx(`annexure:page:${page}`, 3600, JSON.stringify(records));
      logger.info({ page, count: records.length }, 'Cached annexure page');

    }

    await redisClient.setEx('totalPagesAnnexure', 3600, totalPages.toString());
    console.log('Cached totalPagesAnnexure:', totalPages);

  } catch (error) {
    console.error('Error in cacheAnnexure:', error);
  } finally {
    isRunning = false;
  }
}

function startCronJob() {
  logger.info('Cron job started: Caching annexure data every 10 minutes.');

  // Run every 10 minutes
  cron.schedule('*/10 * * * *', cacheAnnexure);
  cacheAnnexure(); // Run immediately on start
}

module.exports = startCronJob;