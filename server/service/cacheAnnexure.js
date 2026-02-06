// server/service/cacheAnnexure.js
const cron = require('node-cron');
const { fn, col } = require('sequelize');
const Annexure = require('../models/Annexure');
const redis = require('redis');
require('dotenv').config();
const logger = require('../utils/logger');


const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});

redisClient.on('error', (err) => logger.error(err, 'Redis Client Error'));
redisClient.connect();


async function cacheAnnexure() {
  try {
    logger.info('Caching annexure data...');


    // Pagination settings
    const PAGE_SIZE = 100;

    // Total Count
    const totalCount = await Annexure.count();
    await redisClient.setEx('totalAnnexureCount', 600, JSON.stringify({ total: totalCount }));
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
    await redisClient.setEx('academicYearCounts', 600, JSON.stringify(formattedAcademicYearCounts));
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
      await redisClient.setEx(`annexure:page:${page}`, 600, JSON.stringify(records));
      logger.info({ page, count: records.length }, 'Cached annexure page');

    }

    await redisClient.setEx('totalPagesAnnexure', 600, totalPages.toString());
    console.log('Cached totalPagesAnnexure:', totalPages);

  } catch (error) {
    console.error('Error in cacheAnnexure:', error);
  }
}

function startCronJob() {
  logger.info('Cron job started: Caching annexure data every 5 seconds.');

  // node-cron supports an optional seconds field as the first field.
  // Use '*/5 * * * * *' to run every 5 seconds.
  cron.schedule('*/5 * * * * *', cacheAnnexure);
  cacheAnnexure(); // Run immediately on start
}

module.exports = startCronJob;