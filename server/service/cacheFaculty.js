// server/cron/cacheFaculty.js (FIXED: Import Op for where clause)
const cron = require('node-cron');
const { Op, fn, col } = require('sequelize');
const Faculty = require('../models/Faculty');
const redis = require('redis');
require('dotenv').config();
const logger = require('../utils/logger');


const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});

redisClient.on('error', (err) => logger.error(err, 'Redis Client Error'));
redisClient.connect();


async function cacheFaculty() {
  try {
    logger.info('Caching faculty data...');


    // Pagination settings
    const PAGE_SIZE = 100;

    // Total Count
    const totalCount = await Faculty.count();
    await redisClient.setEx('totalFacultyCount', 600, JSON.stringify({ total: totalCount }));
    logger.info({ total: totalCount }, 'Cached totalFacultyCount');


    // Example aggregate: Active Faculty Count (fixed to match model: 'true')
    const activeCount = await Faculty.count({ where: { active: 'true' } });
    await redisClient.setEx('activeFacultyCount', 600, activeCount.toString());
    logger.info({ activeCount }, 'Cached activeFacultyCount');


    // Unique Designations
    const uniqueDesignations = await Faculty.findAll({
      attributes: [[fn('DISTINCT', col('designation')), 'designation']],
      where: { designation: { [Op.not]: null } },
      raw: true,
    });
    const formattedDesignations = uniqueDesignations.map(item => item.designation);
    await redisClient.setEx('uniqueDesignations', 600, JSON.stringify(formattedDesignations));
    logger.info({ count: formattedDesignations.length }, 'Cached uniqueDesignations');


    // New: Unique Regular Visiting (for filters)
    const uniqueRegularVisiting = await Faculty.findAll({
      attributes: [[fn('DISTINCT', col('regular_visiting')), 'regular_visiting']],
      where: { regular_visiting: { [Op.not]: null } },
      raw: true,
    });
    const formattedRegularVisiting = uniqueRegularVisiting.map(item => item.regular_visiting);
    await redisClient.setEx('uniqueRegularVisiting', 600, JSON.stringify(formattedRegularVisiting));
    logger.info({ count: formattedRegularVisiting.length }, 'Cached uniqueRegularVisiting');


    // New: Workload Stats (e.g., average workload)
    const avgWorkload = await Faculty.findAll({
      attributes: [[fn('AVG', col('workload')), 'avg_workload']],
      where: { workload: { [Op.not]: null } },
      raw: true,
    });
    await redisClient.setEx('avgWorkload', 600, JSON.stringify({ avg: avgWorkload[0]?.avg_workload || 0 }));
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
      await redisClient.setEx(`faculty:page:${page}`, 600, JSON.stringify(records));
      logger.info({ page, count: records.length }, 'Cached faculty page');

    }

    await redisClient.setEx('totalPagesFaculty', 600, totalPages.toString());
    console.log('Cached totalPagesFaculty:', totalPages);

  } catch (error) {
    console.error('Error in cacheFaculty:', error);
  }
}

function startCronJob() {
  logger.info('Cron job started: Caching faculty data every 5 seconds.');

  // node-cron supports an optional seconds field as the first field.
  // Use '*/5 * * * * *' to run every 5 seconds.
  cron.schedule('*/5 * * * * *', cacheFaculty);
  cacheFaculty(); // Run immediately on start
}

module.exports = startCronJob;