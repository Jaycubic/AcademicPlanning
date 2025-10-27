// server/service/cacheAnnexureStudentCourses.js
const cron = require('node-cron');
const { Op, fn, col } = require('sequelize');
const AnnexureStudentCourses = require('../models/AnnexureStudentCourses');
const redis = require('redis');
require('dotenv').config();

const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});

redisClient.on('error', (err) => console.error('Redis Client Error:', err));
redisClient.connect();

async function cacheAnnexureStudentCourses() {
  try {
    console.log('Caching annexure student courses data...');

    // Total Count
    const totalCount = await AnnexureStudentCourses.count();
    await redisClient.setEx('totalAnnexureStudentCoursesCount', 600, JSON.stringify({ total: totalCount }));
    console.log('Cached totalAnnexureStudentCoursesCount:', { total: totalCount });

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
    console.log('Cached academicYearCountsStudentCourses:', { count: formattedAcademicYearCounts.length });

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
      console.log(`Cached unique values for ${column}:`, { count: unique.length });
    }

    console.log('Caching completed (aggregates and uniques for efficiency).');

  } catch (error) {
    console.error('Error in cacheAnnexureStudentCourses:', error);
  }
}

function startCronJob() {
  console.log('Cron job started: Caching annexure student courses data every 5 minutes.');
  cron.schedule('*/5 * * * *', cacheAnnexureStudentCourses);
  cacheAnnexureStudentCourses(); // Run immediately on start
}

module.exports = startCronJob;
module.exports.cacheAnnexureStudentCourses = cacheAnnexureStudentCourses;