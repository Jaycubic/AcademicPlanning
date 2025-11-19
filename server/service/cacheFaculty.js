// server/cron/cacheFaculty.js (FIXED: Import Op for where clause)
const cron = require('node-cron');
const { Op, fn, col } = require('sequelize');
const Faculty = require('../models/Faculty');
const redis = require('redis');
require('dotenv').config();

const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});

redisClient.on('error', (err) => console.error('Redis Client Error:', err));
redisClient.connect();

async function cacheFaculty() {
  try {
    console.log('Caching faculty data...');

    // Pagination settings
    const PAGE_SIZE = 100;

    // Total Count
    const totalCount = await Faculty.count();
    await redisClient.setEx('totalFacultyCount', 600, JSON.stringify({ total: totalCount }));
    console.log('Cached totalFacultyCount:', { total: totalCount });

    // Example aggregate: Active Faculty Count (fixed to match model: 'true')
    const activeCount = await Faculty.count({ where: { active: 'true' } });
    await redisClient.setEx('activeFacultyCount', 600, activeCount.toString());
    console.log('Cached activeFacultyCount:', activeCount);

    // Unique Designations
    const uniqueDesignations = await Faculty.findAll({
      attributes: [[fn('DISTINCT', col('designation')), 'designation']],
      where: { designation: { [Op.not]: null } },
      raw: true,
    });
    const formattedDesignations = uniqueDesignations.map(item => item.designation);
    await redisClient.setEx('uniqueDesignations', 600, JSON.stringify(formattedDesignations));
    console.log('Cached uniqueDesignations:', { count: formattedDesignations.length });

    // New: Unique Regular Visiting (for filters)
    const uniqueRegularVisiting = await Faculty.findAll({
      attributes: [[fn('DISTINCT', col('regular_visiting')), 'regular_visiting']],
      where: { regular_visiting: { [Op.not]: null } },
      raw: true,
    });
    const formattedRegularVisiting = uniqueRegularVisiting.map(item => item.regular_visiting);
    await redisClient.setEx('uniqueRegularVisiting', 600, JSON.stringify(formattedRegularVisiting));
    console.log('Cached uniqueRegularVisiting:', { count: formattedRegularVisiting.length });

    // New: Workload Stats (e.g., average workload)
    const avgWorkload = await Faculty.findAll({
      attributes: [[fn('AVG', col('workload')), 'avg_workload']],
      where: { workload: { [Op.not]: null } },
      raw: true,
    });
    await redisClient.setEx('avgWorkload', 600, JSON.stringify({ avg: avgWorkload[0]?.avg_workload || 0 }));
    console.log('Cached avgWorkload:', { avg: avgWorkload[0]?.avg_workload || 0 });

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
      console.log(`Cached faculty page ${page}:`, { count: records.length });
    }

    await redisClient.setEx('totalPagesFaculty', 600, totalPages.toString());
    console.log('Cached totalPagesFaculty:', totalPages);

  } catch (error) {
    console.error('Error in cacheFaculty:', error);
  }
}

function startCronJob() {
  console.log('Cron job started: Caching faculty data every 5 seconds.');
  // node-cron supports an optional seconds field as the first field.
  // Use '*/5 * * * * *' to run every 5 seconds.
  cron.schedule('*/5 * * * * *', cacheFaculty);
  cacheFaculty(); // Run immediately on start
}

module.exports = startCronJob;