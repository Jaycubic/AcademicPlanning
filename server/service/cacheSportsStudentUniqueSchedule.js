// server/cron/cacheSportsStudentUniqueSchedule.js
const { Op } = require('sequelize');
const SportsStudentUniqueSchedule = require('../models/SportsStudentUniqueSchedule');
const SportsRegisteredStudents = require('../models/SportsRegisteredStudents');
const redis = require('redis');
require('dotenv').config();
const logger = require('../utils/logger');


const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});

redisClient.on('error', (err) => logger.error(err, 'Redis Client Error'));
redisClient.connect();


async function cacheSportsStudentUniqueSchedules() {
  try {
    logger.info('Caching sports student unique schedule data...');


    // Fetch all raw unique schedules
    const allUniqueSchedules = await SportsStudentUniqueSchedule.findAll({ raw: true });

    if (allUniqueSchedules.length === 0) {
      logger.info('No data to cache.');
      return;
    }


    // Group by stu_num
    const groups = allUniqueSchedules.reduce((acc, rec) => {
      const key = rec.stu_num.trim();
      if (!acc[key]) {
        acc[key] = [];
      }
      acc[key].push(rec);
      return acc;
    }, {});

    const processed = [];

    for (const [stuNum, records] of Object.entries(groups)) {
      if (records.length === 1) {
        processed.push(records[0]);
        continue;
      }

      // Multiple records: Find enrolled sports_course
      const registrations = await SportsRegisteredStudents.findAll({
        where: { stu_num: stuNum },
        raw: true,
      });

      // Filter enrolled (ends with ' - ENROLLED')
      const enrolledRegs = registrations.filter(r => 
        r.add_drop_date && r.add_drop_date.endsWith(' - ENROLLED')
      );

      if (enrolledRegs.length === 0) {
        // Fallback to first record
        processed.push(records[0]);
        logger.info({ stuNum }, 'No enrolled found for student, using fallback.');
        continue;
      }


      // Parse dates and find latest
      const withParsedDates = enrolledRegs.map(r => {
        const datePart = r.add_drop_date.split(' - ')[0]; // e.g., '02-12-2025'
        const [day, month, year] = datePart.split('-');
        const parsedDate = new Date(`${year}-${month}-${day}`);
        return {
          ...r,
          parsedDate,
          sports_course: r.sports_course,
        };
      });

      const latestEnrolled = withParsedDates.reduce((latest, current) => 
        current.parsedDate > latest.parsedDate ? current : latest
      );

      const enrolledCourse = latestEnrolled.sports_course;

      // Find matching record in unique schedules
      const selected = records.find(r => r.sports_course === enrolledCourse);

      if (selected) {
        processed.push(selected);
        console.log(`Selected enrolled course ${enrolledCourse} for ${stuNum}.`);
      } else {
        // Fallback
        processed.push(records[0]);
        console.log(`No matching schedule for enrolled course ${enrolledCourse} for ${stuNum}, using fallback.`);
      }
    }

    // Sort by stu_num
    processed.sort((a, b) => a.stu_num.localeCompare(b.stu_num));

    // Cache settings
    const PAGE_SIZE = 50;
    const CACHE_TTL = 3600; // 1 hour

    // Cache total count
    await redisClient.setEx(totalKey, CACHE_TTL, JSON.stringify({ total: processed.length }));
    logger.info({ total: processed.length }, 'Cached totalSportsStudentUniqueCount');


    // Cache paginated data
    const totalPages = Math.ceil(processed.length / PAGE_SIZE);
    for (let page = 1; page <= totalPages; page++) {
      const pageOffset = (page - 1) * PAGE_SIZE;
      const pageData = processed.slice(pageOffset, pageOffset + PAGE_SIZE);
      await redisClient.setEx(`sportsStudentUnique:page:${page}`, CACHE_TTL, JSON.stringify(pageData));
      logger.info({ page, count: pageData.length }, 'Cached sportsStudentUnique page');
    }

    await redisClient.setEx('totalPagesSportsStudentUnique', CACHE_TTL, totalPages.toString());
    logger.info({ totalPages }, 'Cached totalPagesSportsStudentUnique');

    // Cache full processed list for filtering/search
    await redisClient.setEx('sportsStudentUnique:full', CACHE_TTL, JSON.stringify(processed));
    logger.info({ count: processed.length }, 'Cached full processed data');
  } catch (error) {
    logger.error(error, 'Error in cacheSportsStudentUniqueSchedules');
  }
}


const totalKey = 'totalSportsStudentUniqueCount';

function startCronJob() {
  logger.info('Cron job started: Caching sports student unique schedules every 5 minutes.');

  cron.schedule('*/5 * * * *', cacheSportsStudentUniqueSchedules);
  cacheSportsStudentUniqueSchedules(); // Run immediately on start
}

module.exports = { startCronJob, cacheSportsStudentUniqueSchedules };