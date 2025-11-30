// server/cron/migrateSportsStudentUniqueSchedule.js
const cron = require('node-cron');
const { Op } = require('sequelize');
const SportsRegisteredStudents = require('../models/SportsRegisteredStudents');
const SportsCourseSetup = require('../models/SportsCourseSetup');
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

    // Query changed records from registered students table
    const changedRecords = await SportsRegisteredStudents.findAll({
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
    const changedStuNums = [...new Set(changedRecords.map(rec => rec.stu_num.trim()))]; // Trim spaces if any

    console.log(`Rebuilding schedules for ${changedStuNums.length} unique students...`);

    for (const stuNum of changedStuNums) {
      // Fetch FULL registrations for this stu_num to rebuild accurately
      const fullRegistrations = await SportsRegisteredStudents.findAll({
        where: { stu_num: stuNum },
        raw: true,
      });

      if (fullRegistrations.length === 0) {
        // Student has no registrations (e.g., all deleted) - remove all schedules for this stu_num
        await SportsStudentUniqueSchedule.destroy({
          where: { stu_num: stuNum }
        });
        console.log(`Deleted all schedules for stu_num: ${stuNum}`);
        continue;
      }

      // First, delete existing schedules for this stu_num to handle removals
      await SportsStudentUniqueSchedule.destroy({
        where: { stu_num: stuNum }
      });

      // Now, rebuild and create one entry per unique (stu_num, sports_course, term)
      for (const registration of fullRegistrations) {
        const { sports_course, coach_name, term, student_name } = registration;

        // Fetch all setups for this sports_course and term
        const setups = await SportsCourseSetup.findAll({
          where: {
            sports_course: sports_course,
            term: term,
          },
          raw: true,
        });

        if (setups.length === 0) {
          console.log(`No setups found for ${stuNum} - ${sports_course} (term ${term}). Skipping.`);
          continue;
        }

        // Extract time_slot (assume consistent across setups)
        const time_slot = setups[0].time_slot;

        // Group setups by day, collect formatted dates (DD-MM-YYYY)
        const schedule = setups.reduce((acc, setup) => {
          const day = setup.day;
          if (!acc[day]) {
            acc[day] = [];
          }
          const formattedDate = new Date(setup.date).toLocaleDateString('en-GB'); // DD/MM/YYYY, but replace / with -
          const dateStr = formattedDate.replace(/\//g, '-');
          if (!acc[day].includes(dateStr)) {
            acc[day].push(dateStr);
          }
          return acc;
        }, {});

        // Sort dates per day
        Object.keys(schedule).forEach(day => {
          schedule[day].sort((a, b) => a.localeCompare(b));
        });

        // Prepare the unique schedule record
        const uniqueRec = {
          stu_num: stuNum.trim(),
          coach_name: coach_name,
          sports_course: sports_course,
          student_name: student_name,
          term: term,
          time_slot: time_slot,
          schedule: schedule,
        };

        // Create the record (unique constraint ensures no duplicates)
        await SportsStudentUniqueSchedule.create(uniqueRec);
        console.log(`Created schedule for ${stuNum} - ${sports_course} (term ${term})`);
      }
    }

    // Update last sync timestamp
    const now = new Date().toISOString();
    await redisClient.set(lastSyncKey, now);
    console.log(`Migration complete. Last sync: ${now}`);
  } catch (error) {
    console.error('Error in migrateSportsStudentUniqueSchedule:', error);
  }
}

async function startCronJob() {
  console.log('Cron job started: Migrating unique sports student schedules every hour during the day (9AM-8PM IST).');

  // On start/restart, force full sync by deleting lastSync key
  const lastSyncKey = 'lastSyncSportsUniqueSchedule';
  await redisClient.del(lastSyncKey);
  await migrateSportsStudentUniqueSchedule(); // Run full sync immediately on start

  // Schedule hourly during day (9-20 hour)
  cron.schedule('0 9-20 * * *', migrateSportsStudentUniqueSchedule, {
    timezone: 'Asia/Kolkata'
  });
}

module.exports = startCronJob;