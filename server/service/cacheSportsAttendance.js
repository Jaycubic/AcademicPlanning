// server/cron/cacheSportsAttendance.js
const cron = require('node-cron');
const { Op, fn, col, Sequelize } = require('sequelize');
const SportsAttendance = require('../models/SportsAttendance');
const redis = require('redis');
require('dotenv').config();
const logger = require('../utils/logger');


const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});

redisClient.on('error', (err) => logger.error(err, 'Redis Client Error'));
redisClient.connect();


async function cacheSportsAttendance() {
  try {
    logger.info('Caching sports attendance data...');
    const totalStudents = await SportsAttendance.count({
      distinct: true,
      col: 'stu_num',
    });
    await redisClient.setEx('totalSportsStudents', 300, totalStudents.toString());
    logger.info({ totalStudents }, 'Cached totalSportsStudents');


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
    logger.info('Cached overallSportsSummary');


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
    logger.info({ count: sportsList.length }, 'Sports attendance cache updated');
  } catch (error) {
    logger.error(error, 'Error in cacheSportsAttendance');
  }
}


function startCronJob() {
  logger.info('Cron job started: Caching sports attendance every 5 minutes.');
  cron.schedule('*/5 * * * *', cacheSportsAttendance); // Every 5 min
  cacheSportsAttendance(); // Run immediately
}


module.exports = startCronJob;