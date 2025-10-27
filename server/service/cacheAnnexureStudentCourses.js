// server/cron/cacheAnnexureStudentCourses.js
const cron = require('node-cron');
const { fn, col } = require('sequelize');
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

    // Pagination settings
    const PAGE_SIZE = 100;

    // Total Count
    const totalCount = await AnnexureStudentCourses.count();
    await redisClient.setEx('totalAnnexureStudentCoursesCount', 600, JSON.stringify({ total: totalCount }));
    console.log('Cached totalAnnexureStudentCoursesCount:', { total: totalCount });

    // Example aggregate: Academic Year Counts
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

    // Similar aggregates can be added for other columns if needed

    // Paginated Caching for All Records
    const totalPages = Math.ceil(totalCount / PAGE_SIZE);
    for (let page = 1; page <= totalPages; page++) {
      const offset = (page - 1) * PAGE_SIZE;
      const records = await AnnexureStudentCourses.findAll({
        limit: PAGE_SIZE,
        offset,
        order: [['id', 'ASC']],
        raw: true,
      });
      await redisClient.setEx(`annexurestudentcourses:page:${page}`, 600, JSON.stringify(records));
      console.log(`Cached annexurestudentcourses page ${page}:`, { count: records.length });
    }

    await redisClient.setEx('totalPagesAnnexureStudentCourses', 600, totalPages.toString());
    console.log('Cached totalPagesAnnexureStudentCourses:', totalPages);

  } catch (error) {
    console.error('Error in cacheAnnexureStudentCourses:', error);
  }
}

function startCronJob() {
  console.log('Cron job started: Caching annexure student courses data every 5 seconds.');
  // node-cron supports an optional seconds field as the first field.
  // Use '*/5 * * * * *' to run every 5 seconds.
  cron.schedule('*/5 * * * * *', cacheAnnexureStudentCourses);
  cacheAnnexureStudentCourses(); // Run immediately on start
}

module.exports = startCronJob;