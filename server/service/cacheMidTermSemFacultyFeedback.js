const { fn, col } = require('sequelize');
const MidTermSemFacultyFeedback = require('../models/MidTermSemFacultyFeedback');
const redis = require('redis');
require('dotenv').config();
const logger = require('../utils/logger');


const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});

redisClient.on('error', (err) => logger.error(err, 'Redis Client Error'));
redisClient.connect();


async function cacheMidTermSemFacultyFeedback() {
  try {
    logger.info('Caching mid term sem faculty feedback data...');


    // Pagination settings
    const PAGE_SIZE = 100;

    // Total Count
    const totalCount = await MidTermSemFacultyFeedback.count();
    await redisClient.setEx('totalMidTermSemFacultyFeedbackCount', 600, JSON.stringify({ total: totalCount }));
    logger.info({ total: totalCount }, 'Cached totalMidTermSemFacultyFeedbackCount');


    // Example aggregate: Department Counts
    const departmentCounts = await MidTermSemFacultyFeedback.findAll({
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
    logger.info({ count: formattedDepartmentCounts.length }, 'Cached departmentCounts');


    // Paginated Caching for All Records
    const totalPages = Math.ceil(totalCount / PAGE_SIZE);
    for (let page = 1; page <= totalPages; page++) {
      const offset = (page - 1) * PAGE_SIZE;
      const records = await MidTermSemFacultyFeedback.findAll({
        limit: PAGE_SIZE,
        offset,
        order: [['id', 'ASC']],
        raw: true,
      });
      await redisClient.setEx(`midTermSemFacultyFeedback:page:${page}`, 600, JSON.stringify(records));
      console.log(`Cached mid term sem faculty feedback page ${page}:`, { count: records.length });
    }

    await redisClient.setEx('totalPagesMidTermSemFacultyFeedback', 600, totalPages.toString());
    console.log('Cached totalPagesMidTermSemFacultyFeedback:', totalPages);

  } catch (error) {
    console.error('Error in cacheMidTermSemFacultyFeedback:', error);
  }
}

module.exports = cacheMidTermSemFacultyFeedback;