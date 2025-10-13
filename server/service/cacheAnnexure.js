// server/cron/cacheAnnexure.js
const cron = require('node-cron');
const { fn, col } = require('sequelize');
const Annexure = require('../models/Annexure');
const redis = require('redis');
require('dotenv').config();

const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});

redisClient.on('error', (err) => console.error('Redis Client Error:', err));
redisClient.connect();

async function cacheAnnexure() {
  try {
    console.log('Caching annexure data...');

    // Pagination settings
    const PAGE_SIZE = 100;

    // Total Count
    const totalCount = await Annexure.count();
    await redisClient.setEx('totalAnnexureCount', 600, JSON.stringify({ total: totalCount }));
    console.log('Cached totalAnnexureCount:', { total: totalCount });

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
    console.log('Cached academicYearCounts:', { count: formattedAcademicYearCounts.length });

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
      console.log(`Cached annexure page ${page}:`, { count: records.length });
    }

    await redisClient.setEx('totalPagesAnnexure', 600, totalPages.toString());
    console.log('Cached totalPagesAnnexure:', totalPages);

  } catch (error) {
    console.error('Error in cacheAnnexure:', error);
  }
}

function startCronJob() {
  console.log('Cron job started: Caching annexure data every 5 seconds.');
  // node-cron supports an optional seconds field as the first field.
  // Use '*/5 * * * * *' to run every 5 seconds.
  cron.schedule('*/5 * * * * *', cacheAnnexure);
  cacheAnnexure(); // Run immediately on start
}

module.exports = startCronJob;