// server/cron/migrateSportsStudentUniqueSchedule.js
const cron = require('node-cron');
const { Op } = require('sequelize');
const SportsStudentScheduleAndDate = require('../models/SportsStudentScheduleAndDate');
const SportsStudentUniqueSchedule = require('../models/SportsStudentUniqueSchedule');
const redis = require('redis');
require('dotenv').config();

const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});

redisClient.on('error', (err) => console.error('Redis Client Error:', err));
redisClient.connect();

async function migrateSportsStudentUniqueSchedule() {
  try {
    console.log('Running migration for unique sports student schedules...');

    const lastSyncKey = 'lastSyncSportsUniqueSchedule';
    let lastSync = await redisClient.get(lastSyncKey);
    if (!lastSync) {
      lastSync = '1970-01-01T00:00:00.000Z'; // Distant past for initial full sync
    }

    // Query changed records from main table
    const changedRecords = await SportsStudentScheduleAndDate.findAll({
      where: {
        updated_at: { [Op.gt]: lastSync }
      },
      raw: true,
    });

    if (changedRecords.length === 0) {
      console.log('No changes detected. Skipping migration.');
      return;
    }

    // Get unique stu_nums affected
    const changedStuNums = [...new Set(changedRecords.map(rec => rec.stu_num.trim()))]; // Trim spaces as seen in CSV

    console.log(`Rebuilding ${changedStuNums.length} unique student schedules...`);

    for (const stuNum of changedStuNums) {
      // Fetch FULL group for this stu_num to rebuild accurately
      const fullGroupRecords = await SportsStudentScheduleAndDate.findAll({
        where: { stu_num: stuNum },
        raw: true,
      });

      if (fullGroupRecords.length === 0) {
        // Student has no records (e.g., deleted) - remove from unique table
        await SportsStudentUniqueSchedule.destroy({
          where: { stu_num: stuNum }
        });
        console.log(`Deleted unique schedule for stu_num: ${stuNum}`);
        continue;
      }

      // Group and aggregate
      const aggregated = fullGroupRecords.reduce((acc, rec) => {
        const key = rec.stu_num.trim();
        if (!acc[key]) {
          acc[key] = {
            stu_num: key,
            coach_name: rec.coach_name,
            sports_course: rec.sports_course,
            student_name: rec.student_name,
            term: rec.term,
            time_slot: rec.time_slot,
            schedule: {},
          };
        }

        const sched = acc[key].schedule;
        if (!sched[rec.day]) {
          sched[rec.day] = [];
        }
        if (!sched[rec.day].includes(rec.date)) {
          sched[rec.day].push(rec.date);
        }

        return acc;
      }, {});

      const uniqueRec = Object.values(aggregated)[0];

      // Sort dates per day for consistency
      Object.keys(uniqueRec.schedule).forEach(day => {
        uniqueRec.schedule[day].sort((a, b) => a.localeCompare(b));
      });

      // Upsert into unique table
      await SportsStudentUniqueSchedule.upsert(uniqueRec);
      console.log(`Upserted unique schedule for stu_num: ${stuNum}`);
    }

    // Update last sync timestamp
    const now = new Date().toISOString();
    await redisClient.set(lastSyncKey, now);
    console.log(`Migration complete. Last sync: ${now}`);
  } catch (error) {
    console.error('Error in migrateSportsStudentUniqueSchedule:', error);
  }
}

function startCronJob() {
  console.log('Cron job started: Migrating unique sports student schedules every 2 minutes during day (9 AM - 6 PM IST).');
  cron.schedule('0 */2 9-18 * * *', migrateSportsStudentUniqueSchedule, {
    timezone: 'Asia/Kolkata'
  });
  migrateSportsStudentUniqueSchedule(); // Run immediately on start
}

module.exports = startCronJob;