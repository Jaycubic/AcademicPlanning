// server/cron/cacheSportsStudentUniqueSchedule.js
const { Op } = require('sequelize');
const SportsStudentUniqueSchedule = require('../models/SportsStudentUniqueSchedule');
const SportsRegisteredStudents = require('../models/SportsRegisteredStudents');
const redis = require('redis');
require('dotenv').config();

const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});

redisClient.on('error', (err) => console.error('Redis Client Error:', err));
redisClient.connect();

async function cacheSportsStudentUniqueSchedules() {
  try {
    console.log('Caching sports student unique schedule data...');

    // Fetch all raw unique schedules
    const allUniqueSchedules = await SportsStudentUniqueSchedule.findAll({ raw: true });

    if (allUniqueSchedules.length === 0) {
      console.log('No data to cache.');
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
        console.log(`No enrolled found for ${stuNum}, using fallback.`);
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
    console.log('Cached totalSportsStudentUniqueCount:', { total: processed.length });

    // Cache paginated data
    const totalPages = Math.ceil(processed.length / PAGE_SIZE);
    for (let page = 1; page <= totalPages; page++) {
      const pageOffset = (page - 1) * PAGE_SIZE;
      const pageData = processed.slice(pageOffset, pageOffset + PAGE_SIZE);
      await redisClient.setEx(`sportsStudentUnique:page:${page}`, CACHE_TTL, JSON.stringify(pageData));
      console.log(`Cached sportsStudentUnique page ${page}:`, { count: pageData.length });
    }

    await redisClient.setEx('totalPagesSportsStudentUnique', CACHE_TTL, totalPages.toString());
    console.log('Cached totalPagesSportsStudentUnique:', totalPages);

    // Cache full processed list for filtering/search
    await redisClient.setEx('sportsStudentUnique:full', CACHE_TTL, JSON.stringify(processed));
    console.log('Cached full processed data:', { count: processed.length });

  } catch (error) {
    console.error('Error in cacheSportsStudentUniqueSchedules:', error);
  }
}

const totalKey = 'totalSportsStudentUniqueCount';

function startCronJob() {
  console.log('Cron job started: Caching sports student unique schedules every 5 minutes.');
  cron.schedule('*/5 * * * *', cacheSportsStudentUniqueSchedules);
  cacheSportsStudentUniqueSchedules(); // Run immediately on start
}

module.exports = { startCronJob, cacheSportsStudentUniqueSchedules };