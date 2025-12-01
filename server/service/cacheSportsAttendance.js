// server/cron/cacheSportsAttendance.js
const cron = require('node-cron');
const { Op, fn, col, Sequelize } = require('sequelize');
const SportsAttendance = require('../models/SportsAttendance');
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
        [Sequelize.literal(`SUM(CASE WHEN "attendance" = 'P' THEN 1 ELSE 0 END)`), 'total_present'],
        [Sequelize.literal(`COUNT(*) - SUM(CASE WHEN "attendance" = 'P' THEN 1 ELSE 0 END)`), 'total_absent'],
      ],
      raw: true,
    });
    await redisClient.setEx('overallSportsSummary', 300, JSON.stringify(overallSummary[0]));

    // Unique sports names (parsed)
    const uniqueSportsQuery = `
      SELECT DISTINCT REGEXP_REPLACE(sports_course, E'^(.*?)\\\\-(.*?)\\\\-(.*?)\\\\-(.*)$', '\\\\4', 'g') AS sport_name
      FROM app.sports_attendance
      WHERE sports_course IS NOT NULL
      ORDER BY sport_name
    `;
    const uniqueSports = await SportsAttendance.sequelize.query(uniqueSportsQuery, { type: Sequelize.QueryTypes.SELECT });
    const sportsList = uniqueSports.map(s => s.sport_name).filter(Boolean).sort();
    await redisClient.setEx('uniqueSportsNames', 600, JSON.stringify(sportsList));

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