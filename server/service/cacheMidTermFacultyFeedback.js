const { fn, col } = require('sequelize');
const MidTermFacultyFeedback = require('../models/MidTermFacultyFeedback');
const redis = require('redis');
require('dotenv').config();

const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});

redisClient.on('error', (err) => console.error('Redis Client Error:', err));
redisClient.connect();

async function cacheMidTermFacultyFeedback() {
  try {
    console.log('Caching mid term faculty feedback data...');

    // Pagination settings
    const PAGE_SIZE = 100;

    // Total Count
    const totalCount = await MidTermFacultyFeedback.count();
    await redisClient.setEx('totalMidTermFacultyFeedbackCount', 600, JSON.stringify({ total: totalCount }));
    console.log('Cached totalMidTermFacultyFeedbackCount:', { total: totalCount });

    // Example aggregate: Department Counts
    const departmentCounts = await MidTermFacultyFeedback.findAll({
      attributes: ['department_account_name', [fn('COUNT', col('department_account_name')), 'count']],
      group: ['department_account_name'],
      order: [['department_account_name', 'ASC']],
      raw: true,
    });
    const formattedDepartmentCounts = departmentCounts.map(item => ({
      department_account_name: item.department_account_name,
      count: parseInt(item.count),
    }));
    await redisClient.setEx('departmentCounts', 600, JSON.stringify(formattedDepartmentCounts));
    console.log('Cached departmentCounts:', { count: formattedDepartmentCounts.length });

    // Paginated Caching for All Records
    const totalPages = Math.ceil(totalCount / PAGE_SIZE);
    for (let page = 1; page <= totalPages; page++) {
      const offset = (page - 1) * PAGE_SIZE;
      const records = await MidTermFacultyFeedback.findAll({
        limit: PAGE_SIZE,
        offset,
        order: [['id', 'ASC']],
        raw: true,
      });
      await redisClient.setEx(`midTermFacultyFeedback:page:${page}`, 600, JSON.stringify(records));
      console.log(`Cached mid term faculty feedback page ${page}:`, { count: records.length });
    }

    await redisClient.setEx('totalPagesMidTermFacultyFeedback', 600, totalPages.toString());
    console.log('Cached totalPagesMidTermFacultyFeedback:', totalPages);

  } catch (error) {
    console.error('Error in cacheMidTermFacultyFeedback:', error);
  }
}

module.exports = cacheMidTermFacultyFeedback;