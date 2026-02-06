// server/services/cacheClassroomMaster.js
const { fn, col } = require('sequelize');
const ClassroomMaster = require('../models/ClassroomMaster');
const redis = require('redis');
require('dotenv').config();
const logger = require('../utils/logger');


const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});

redisClient.on('error', (err) => logger.error(err, 'Redis Client Error'));
redisClient.connect();


async function cacheClassroomMaster() {
  try {
    logger.info('Caching classroom master data...');


    // Pagination settings
    const PAGE_SIZE = 100;

    // Total Count
    const totalCount = await ClassroomMaster.count();
    await redisClient.setEx('totalClassroomMasterCount', 600, JSON.stringify({ total: totalCount }));
    logger.info({ total: totalCount }, 'Cached totalClassroomMasterCount');


    // Example aggregate: Building Name Counts
    const buildingNameCounts = await ClassroomMaster.findAll({
      attributes: ['building_name', [fn('COUNT', col('building_name')), 'count']],
      group: ['building_name'],
      order: [['building_name', 'ASC']],
      raw: true,
    });
    const formattedBuildingNameCounts = buildingNameCounts.map(item => ({
      building_name: item.building_name,
      count: parseInt(item.count),
    }));
    await redisClient.setEx('buildingNameCounts', 600, JSON.stringify(formattedBuildingNameCounts));
    logger.info({ count: formattedBuildingNameCounts.length }, 'Cached buildingNameCounts');


    // Paginated Caching for All Records
    const totalPages = Math.ceil(totalCount / PAGE_SIZE);
    for (let page = 1; page <= totalPages; page++) {
      const offset = (page - 1) * PAGE_SIZE;
      const records = await ClassroomMaster.findAll({
        limit: PAGE_SIZE,
        offset,
        order: [['id', 'ASC']],
        raw: true,
      });
      await redisClient.setEx(`classroomMaster:page:${page}`, 600, JSON.stringify(records));
      logger.info({ page, count: records.length }, 'Cached classroom master page');

    }

    await redisClient.setEx('totalPagesClassroomMaster', 600, totalPages.toString());
    console.log('Cached totalPagesClassroomMaster:', totalPages);

  } catch (error) {
    console.error('Error in cacheClassroomMaster:', error);
  }
}

module.exports = cacheClassroomMaster;