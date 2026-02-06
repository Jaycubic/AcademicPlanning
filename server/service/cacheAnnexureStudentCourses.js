// server/service/cacheAnnexureStudentCourses.js
const cron = require('node-cron');
const { Op, fn, col } = require('sequelize');
const AnnexureStudentCourses = require('../models/AnnexureStudentCourses');
const redis = require('redis');
require('dotenv').config();
const logger = require('../utils/logger');


const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});

redisClient.on('error', (err) => logger.error(err, 'Redis Client Error'));
redisClient.connect();


async function cacheAnnexureStudentCourses() {
  try {
    logger.info('Caching annexure student courses data...');


    // Total Count
    const totalCount = await AnnexureStudentCourses.count();
    await redisClient.setEx('totalAnnexureStudentCoursesCount', 600, JSON.stringify({ total: totalCount }));
    logger.info({ total: totalCount }, 'Cached totalAnnexureStudentCoursesCount');


    // Aggregate: Academic Year Counts
    const academicYearCounts = await AnnexureStudentCourses.findAll({
      attributes: ['academic_year', [fn('COUNT', col('academic_year')), 'count']],
      group: ['academic_year'],
      order: [['academic_year', 'ASC']],
      raw: true,
    });
    const formattedAcademicYearCounts = academicYearCounts.map(item => ({
      academic_year: item.academic_year,
      count: parseInt(item.count),
    }));
    await redisClient.setEx('academicYearCountsStudentCourses', 600, JSON.stringify(formattedAcademicYearCounts));
    logger.info({ count: formattedAcademicYearCounts.length }, 'Cached academicYearCountsStudentCourses');


    // Cache unique values for filterable columns
    const filterableColumns = ['batch', 'academic_year', 'semester', 'course_code', 'year', 'attribute', 'department', 'area'];
    for (const column of filterableColumns) {
      const values = await AnnexureStudentCourses.findAll({
        attributes: [[fn('DISTINCT', col(column)), column]],
        where: { [column]: { [Op.not]: null } },
        order: [[column, 'ASC']],
        raw: true,
      });
      const unique = values.map(v => v[column]).filter(val => val !== '' && val !== null).sort();
      await redisClient.setEx(`uniqueAnnexureStudentCourses:${column}`, 600, JSON.stringify(unique));
      logger.info({ column, count: unique.length }, 'Cached unique values');
    }

    logger.info('Caching completed (aggregates and uniques for efficiency).');
  } catch (error) {
    logger.error(error, 'Error in cacheAnnexureStudentCourses');
  }
}


function startCronJob() {
  logger.info('Cron job started: Caching annexure student courses data every 5 minutes.');

  cron.schedule('*/5 * * * *', cacheAnnexureStudentCourses);
  cacheAnnexureStudentCourses(); // Run immediately on start
}

module.exports = startCronJob;
module.exports.cacheAnnexureStudentCourses = cacheAnnexureStudentCourses;