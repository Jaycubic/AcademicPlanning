// server/cron/cacheFaculty.js (FIXED: Import Op for where clause)
const cron = require('node-cron');
const { Op, fn, col } = require('sequelize');
const Faculty = require('../models/Faculty');
const redisClient = require('../utils/redisClient'); // Use singleton
require('dotenv').config();
const logger = require('../utils/logger');

let isRunning = false;

async function cacheFaculty() {
  if (isRunning) {
      logger.warn('Skipping cacheFaculty run: Previous job still active.');
      return;
  }
  isRunning = true;

  try {
    logger.info('Caching faculty data...');


    // Pagination settings
    const PAGE_SIZE = 100;

    // Total Count
    const totalCount = await Faculty.count();
    await redisClient.setEx('totalFacultyCount', 3600, JSON.stringify({ total: totalCount }));
    logger.info({ total: totalCount }, 'Cached totalFacultyCount');


    // Example aggregate: Active Faculty Count (fixed to match model: 'true')
    const activeCount = await Faculty.count({ where: { active: 'true' } });
    await redisClient.setEx('activeFacultyCount', 3600, activeCount.toString());
    logger.info({ activeCount }, 'Cached activeFacultyCount');


    // Unique Designations
    const uniqueDesignations = await Faculty.findAll({
      attributes: [[fn('DISTINCT', col('designation')), 'designation']],
      where: { designation: { [Op.not]: null } },
      raw: true,
    });
    const formattedDesignations = uniqueDesignations.map(item => item.designation);
    await redisClient.setEx('uniqueDesignations', 3600, JSON.stringify(formattedDesignations));
    logger.info({ count: formattedDesignations.length }, 'Cached uniqueDesignations');


    // New: Unique Regular Visiting (for filters)
    const uniqueRegularVisiting = await Faculty.findAll({
      attributes: [[fn('DISTINCT', col('regular_visiting')), 'regular_visiting']],
      where: { regular_visiting: { [Op.not]: null } },
      raw: true,
    });
    const formattedRegularVisiting = uniqueRegularVisiting.map(item => item.regular_visiting);
    await redisClient.setEx('uniqueRegularVisiting', 3600, JSON.stringify(formattedRegularVisiting));
    logger.info({ count: formattedRegularVisiting.length }, 'Cached uniqueRegularVisiting');


    // New: Workload Stats (e.g., average workload)
    const avgWorkload = await Faculty.findAll({
      attributes: [[fn('AVG', col('workload')), 'avg_workload']],
      where: { workload: { [Op.not]: null } },
      raw: true,
    });
    await redisClient.setEx('avgWorkload', 3600, JSON.stringify({ avg: avgWorkload[0]?.avg_workload || 0 }));
    logger.info({ avg: avgWorkload[0]?.avg_workload || 0 }, 'Cached avgWorkload');


    // Note: Address is text/long; caching unique would be memory-heavy, so skipped. Use DB queries for filters.

    // Paginated Caching for All Records (includes all new columns via raw: true)
    const totalPages = Math.ceil(totalCount / PAGE_SIZE);
    for (let page = 1; page <= totalPages; page++) {
      const offset = (page - 1) * PAGE_SIZE;
      const records = await Faculty.findAll({
        limit: PAGE_SIZE,
        offset,
        order: [['id', 'ASC']],
        raw: true,
      });
      await redisClient.setEx(`faculty:page:${page}`, 3600, JSON.stringify(records));
      logger.info({ page, count: records.length }, 'Cached faculty page');

    }

    await redisClient.setEx('totalPagesFaculty', 3600, totalPages.toString());
    console.log('Cached totalPagesFaculty:', totalPages);

  } catch (error) {
    console.error('Error in cacheFaculty:', error);
  } finally {
    isRunning = false;
  }
}

function startCronJob() {
  logger.info('Cron job started: Caching faculty data every 10 minutes.');

  // Run every 10 minutes
  cron.schedule('*/10 * * * *', cacheFaculty);
  cacheFaculty(); // Run immediately on start
}

module.exports = startCronJob;