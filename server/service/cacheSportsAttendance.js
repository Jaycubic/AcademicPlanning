// server/cron/cacheSportsAttendance.js
const cron = require('node-cron');
const SportsAttendance = require('../models/SportsAttendance');
const { fn, col } = require('sequelize');
const redis = require('redis');
require('dotenv').config();

const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});

redisClient.on('error', (err) => console.error('Redis Client Error:', err));
redisClient.connect();

async function cacheSportsAttendance() {
  try {
    console.log('Caching sports attendance data...');

    // Total unique students
    const totalStudents = await SportsAttendance.count({
      distinct: true,
      col: 'stu_num',
    });
    await redisClient.setEx('totalSportsStudents', 300, totalStudents.toString());

    // Overall summaries
    const overallSummary = await SportsAttendance.findAll({
      attributes: [
        [fn('COUNT', col('*')), 'total_sessions'],
        [fn('SUM', fn('CASE', [col('attendance'), 'P', 1, 0])), 'total_present'],
        [fn('COUNT', col('*')) - fn('SUM', fn('CASE', [col('attendance'), 'P', 1, 0])), 'total_absent'],
      ],
      raw: true,
    });
    await redisClient.setEx('overallSportsSummary', 300, JSON.stringify(overallSummary[0]));

    // Unique sports names (parsed)
    const uniqueSports = await SportsAttendance.findAll({
      attributes: [[fn('DISTINCT', fn('REGEXP_REPLACE', col('sports_course'), "'^(.*?)\\-(.*?)\\-(.*?)\\-(.*)$'", "'\\4'", 'g')), 'sport_name']],
      where: { sports_course: { [Op.ne]: null } },
      raw: true,
    });
    const sportsList = uniqueSports.map(s => s.sport_name).filter(Boolean).sort();
    await redisClient.setEx('uniqueSportsNames', 600, JSON.stringify(sportsList));

    // Similar for other filters if needed (course_codes, etc.)
    // Paginated data cache can be handled in controller for dynamism

    console.log('Sports attendance cache updated.');
  } catch (error) {
    console.error('Error in cacheSportsAttendance:', error);
  }
}

function startCronJob() {
  console.log('Cron job started: Caching sports attendance every 5 minutes.');
  cron.schedule('*/5 * * * *', cacheSportsAttendance); // Every 5 min
  cacheSportsAttendance(); // Run immediately
}

module.exports = startCronJob;