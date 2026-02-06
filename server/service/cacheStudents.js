// server/service/cacheStudents.js
const cron = require('node-cron');
const { fn, col } = require('sequelize');
const StudentsMajorMinor = require('../models/StudentsMajorMinor');
const redis = require('redis');
require('dotenv').config();
const logger = require('../utils/logger');


const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});

redisClient.on('error', (err) => logger.error(err, 'Redis Client Error'));
redisClient.connect();


async function cacheStudents() {
  try {
    logger.info('Caching students data...');


    // Pagination settings
    const PAGE_SIZE = 100;

    // Total Student Count
    const totalCount = await StudentsMajorMinor.count();
    await redisClient.setEx('totalStudentsCount', 600, JSON.stringify({ total: totalCount }));
    logger.info({ total: totalCount }, 'Cached totalStudentsCount');


    // Batch Counts (aggregate example)
    const batchCounts = await StudentsMajorMinor.findAll({
      attributes: ['batch', [fn('COUNT', col('batch')), 'count']],
      group: ['batch'],
      order: [['batch', 'ASC']],
      raw: true,
    });
    const formattedBatchCounts = batchCounts.map(item => ({
      batch: item.batch,
      count: parseInt(item.count),
    }));
    await redisClient.setEx('batchCounts', 600, JSON.stringify(formattedBatchCounts));
    logger.info({ count: formattedBatchCounts.length }, 'Cached batchCounts');


    // Major Counts (aggregate example)
    const majorCounts = await StudentsMajorMinor.findAll({
      attributes: ['major', [fn('COUNT', col('major')), 'count']],
      group: ['major'],
      order: [[fn('COUNT', col('major')), 'DESC']],
      raw: true,
    });
    const formattedMajorCounts = majorCounts.map(item => ({
      major: item.major || 'Unknown',
      count: parseInt(item.count),
    }));
    await redisClient.setEx('majorCounts', 600, JSON.stringify(formattedMajorCounts));
    logger.info({ count: formattedMajorCounts.length }, 'Cached majorCounts');


    // Secondary Major Counts (aggregate example)
    const secondaryMajorCounts = await StudentsMajorMinor.findAll({
      attributes: ['secondary_major', [fn('COUNT', col('secondary_major')), 'count']],
      group: ['secondary_major'],
      order: [[fn('COUNT', col('secondary_major')), 'DESC']],
      raw: true,
    });
    const formattedSecondaryMajorCounts = secondaryMajorCounts.map(item => ({
      secondary_major: item.secondary_major || 'Unknown',
      count: parseInt(item.count),
    }));
    await redisClient.setEx('secondaryMajorCounts', 600, JSON.stringify(formattedSecondaryMajorCounts));
    logger.info({ count: formattedSecondaryMajorCounts.length }, 'Cached secondaryMajorCounts');


    // Discipline Counts (aggregate example)
    const disciplineCounts = await StudentsMajorMinor.findAll({
      attributes: ['discipline', [fn('COUNT', col('discipline')), 'count']],
      group: ['discipline'],
      order: [[fn('COUNT', col('discipline')), 'DESC']],
      raw: true,
    });
    const formattedDisciplineCounts = disciplineCounts.map(item => ({
      discipline: item.discipline || 'Unknown',
      count: parseInt(item.count),
    }));
    await redisClient.setEx('disciplineCounts', 600, JSON.stringify(formattedDisciplineCounts));
    logger.info({ count: formattedDisciplineCounts.length }, 'Cached disciplineCounts');


    // Discipline Description Counts (aggregate example)
    const disciplineDescriptionCounts = await StudentsMajorMinor.findAll({
      attributes: ['discipline_description', [fn('COUNT', col('discipline_description')), 'count']],
      group: ['discipline_description'],
      order: [[fn('COUNT', col('discipline_description')), 'DESC']],
      raw: true,
    });
    const formattedDisciplineDescriptionCounts = disciplineDescriptionCounts.map(item => ({
      discipline_description: item.discipline_description || 'Unknown',
      count: parseInt(item.count),
    }));
    await redisClient.setEx('disciplineDescriptionCounts', 600, JSON.stringify(formattedDisciplineDescriptionCounts));
    logger.info({ count: formattedDisciplineDescriptionCounts.length }, 'Cached disciplineDescriptionCounts');


    // Similar aggregates for minor and degree if needed can be added here

    // Paginated Caching for All Students
    const totalPages = Math.ceil(totalCount / PAGE_SIZE);
    for (let page = 1; page <= totalPages; page++) {
      const offset = (page - 1) * PAGE_SIZE;
      const students = await StudentsMajorMinor.findAll({
        limit: PAGE_SIZE,
        offset,
        order: [['id', 'ASC']],
        raw: true,
      });
      await redisClient.setEx(`students:page:${page}`, 600, JSON.stringify(students));
      logger.info({ page, count: students.length }, 'Cached students page');

    }

    await redisClient.setEx('totalPages', 600, totalPages.toString());
    console.log('Cached totalPages:', totalPages);

  } catch (error) {
    console.error('Error in cacheStudents:', error);
  }
}

function startCronJob() {
  logger.info('Cron job started: Caching students data every 5 seconds.');

  // Run every 5 seconds using node-cron expression
  cron.schedule('*/5 * * * * *', cacheStudents);
  cacheStudents(); // Run immediately on start
}

module.exports = startCronJob;