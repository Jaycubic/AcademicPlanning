// server/services/cacheCourseAreaMaster.js
const { fn, col } = require('sequelize');
const redisClient = require('../utils/redisClient');
const CourseAreaMaster = require('../models/CourseAreaMaster');
require('dotenv').config();
const logger = require('../utils/logger');


async function cacheCourseAreaMaster() {
  try {
    logger.info('Caching course area master data...');


    // Pagination settings
    const PAGE_SIZE = 100;

    // Total Count
    const totalCount = await CourseAreaMaster.count();
    await redisClient.setEx('totalCourseAreaMasterCount', 600, JSON.stringify({ total: totalCount }));
    logger.info({ total: totalCount }, 'Cached totalCourseAreaMasterCount');


    // Example aggregate: Area Counts
    const areaCounts = await CourseAreaMaster.findAll({
      attributes: ['area', [fn('COUNT', col('area')), 'count']],
      group: ['area'],
      order: [['area', 'ASC']],
      raw: true,
    });
    const formattedAreaCounts = areaCounts.map(item => ({
      area: item.area,
      count: parseInt(item.count),
    }));
    await redisClient.setEx('areaCounts', 600, JSON.stringify(formattedAreaCounts));
    logger.info({ count: formattedAreaCounts.length }, 'Cached areaCounts');


    // Paginated Caching for All Records
    const totalPages = Math.ceil(totalCount / PAGE_SIZE);
    for (let page = 1; page <= totalPages; page++) {
      const offset = (page - 1) * PAGE_SIZE;
      const records = await CourseAreaMaster.findAll({
        limit: PAGE_SIZE,
        offset,
        order: [['id', 'ASC']],
        raw: true,
      });
      await redisClient.setEx(`courseAreaMaster:page:${page}`, 600, JSON.stringify(records));
      logger.info({ page, count: records.length }, 'Cached course area master page');

    }

    await redisClient.setEx('totalPagesCourseAreaMaster', 600, totalPages.toString());
    console.log('Cached totalPagesCourseAreaMaster:', totalPages);

  } catch (error) {
    console.error('Error in cacheCourseAreaMaster:', error);
  }
}

module.exports = cacheCourseAreaMaster;