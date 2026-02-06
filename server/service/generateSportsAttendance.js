// server/service/generateSportsAttendance.js
const cron = require('node-cron');
const { Op } = require('sequelize');
const SportsRegisteredStudents = require('../models/SportsRegisteredStudents');
const SportsAttDeviceLog1Part1 = require('../models/SportsAttDeviceLog1Part1');
const SportsStudentUniqueSchedule = require('../models/SportsStudentUniqueSchedule');
const SportsAttendance = require('../models/SportsAttendance');
const SportsCourseSetup = require('../models/SportsCourseSetup'); // Added model
const redis = require('redis');
require('dotenv').config();
const logger = require('../utils/logger');


const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});

redisClient.on('error', (err) => logger.error(err, 'Redis Client Error'));
redisClient.connect();


// Helper functions
function timeToMinutes(timeStr) {
  if (!timeStr) return null;
  const [h, m] = timeStr.split(':').map(Number);
  return h * 60 + m;
}

function parseDate(dateStr) {
  const [d, m, y] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d);
}

// Convert YYYY-MM-DD to DD-MM-YYYY
function formatDateToDDMMYYYY(dateStr) {
  if (!dateStr) return null;
  const date = new Date(dateStr);
  const d = String(date.getDate()).padStart(2, '0');
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const y = date.getFullYear();
  return `${d}-${m}-${y}`;
}

function getWeekday(dateStr) {
  // Parsing YYYY-MM-DD from DB or DD-MM-YYYY depending on source
  // We will standardize on converting whatever we have to a JS Date
  // If dateStr is YYYY-MM-DD (ISO)
  let date = new Date(dateStr);
  // If invalid, try DD-MM-YYYY
  if (isNaN(date.getTime())) {
    date = parseDate(dateStr);
  }
  return date.toLocaleDateString('en-US', { weekday: 'long' });
}

async function rebuildAttendanceForStudent(stuNum) {
  logger.info({ stuNum }, 'Rebuilding attendance for student');


  // Delete existing attendance for this student
  // NOTE: This might be aggressive if we only want to update, but ensures clean state
  await SportsAttendance.destroy({
    where: { stu_num: stuNum },
  });

  // Get all registrations for this student
  const registrations = await SportsRegisteredStudents.findAll({
    where: { stu_num: stuNum },
    raw: true,
  });

  if (registrations.length === 0) {
    logger.info({ stuNum }, 'No registrations found for student. Skipping.');
    return;
  }


  // Get all punches for this student
  const allPunches = await SportsAttDeviceLog1Part1.findAll({
    where: { stu_num: stuNum },
    raw: true,
  });

  // Group punches by date for efficiency
  // Punches are usually in DD-MM-YYYY or YYYY-MM-DD. check sample data if needed.
  // Assuming punches correspond to what we expect. Device logs often have varied formats.
  // Let's assume standard format matches what we compare against (DD-MM-YYYY)
  const punchesByDate = allPunches.reduce((acc, punch) => {
    const date = punch.punch_date; // Should be checked format
    if (!acc[date]) acc[date] = [];
    acc[date].push(punch);
    return acc;
  }, {});

  // Process each registration (course)
  for (const reg of registrations) {
    const { sports_course, coach_name, term, student_name } = reg;

    // Get the unique schedule for this course to find the time_slot
    const uniqueSched = await SportsStudentUniqueSchedule.findOne({
      where: {
        stu_num: stuNum,
        sports_course: sports_course,
        term: term,
      },
      raw: true,
    });

    if (!uniqueSched) {
      logger.info({ stuNum, sports_course }, 'No unique schedule found for student. Skipping.');
      continue;
    }


    // We no longer strictly require time_slot to be present or match
    // if (!time_slot) {
    //   console.log(`No time_slot found for ${stuNum} - ${sports_course}. Proceeding with date-only match.`);
    // }

    // Constraint Logic: Parse add_drop_date
    let strictStartDate = null;
    let strictEndDate = null;

    if (reg.add_drop_date) {
      // Format: "DD-MM-YYYY - STATUS"
      const parts = reg.add_drop_date.split(' - ');
      if (parts.length >= 2) {
        const datePart = parts[0];
        const statusPart = parts[1];

        // Parse DD-MM-YYYY to Date object
        const [d, m, y] = datePart.split('-').map(Number);
        const eventDate = new Date(y, m - 1, d); // Local time construction

        if (statusPart === 'ENROLLED') {
          strictStartDate = eventDate;
        } else if (statusPart === 'DROPPED') {
          strictEndDate = eventDate;
        }
      }
    }

    // NEW LOGIC: Verify against SportsCourseSetup with Strict Windowing
    const currentDateTime = new Date();

    const dateFilter = {
      [Op.lte]: currentDateTime // Default: up to now
    };

    if (strictStartDate) {
      dateFilter[Op.gte] = strictStartDate;
    }
    if (strictEndDate) {
      // If we have an end date (DROP), we ensure we don't go past it
      // AND we also don't go past current time (though drop is likely in past)
      dateFilter[Op.lte] = strictEndDate < currentDateTime ? strictEndDate : currentDateTime;
    }

    const validSessions = await SportsCourseSetup.findAll({
      where: {
        sports_course: sports_course,
        term: term,
        date: dateFilter
      },
      raw: true,
      order: [['date', 'ASC']]
    });

    logger.info({ stuNum, sports_course, sessionCount: validSessions.length }, 'Found valid past sessions for student');


    for (const session of validSessions) {
      // session.date is likely YYYY-MM-DD from Sequelize DATEONLY
      // We need to match with punches which might be DD-MM-YYYY
      // Let's assume we need to convert session.date to DD-MM-YYYY for punch lookup
      const sessionDateISO = session.date; // YYYY-MM-DD
      const sessionDateDDMMYYYY = formatDateToDDMMYYYY(sessionDateISO);

      // Get punches for this date
      // Try both formats to be safe if DB is inconsistent, or just the one we expect
      const datePunches = punchesByDate[sessionDateDDMMYYYY] || punchesByDate[sessionDateISO] || [];

      // Find the earliest punch
      let selectedPunch = null;
      let minTime = Infinity;
      for (const punch of datePunches) {
        const pMin = timeToMinutes(punch.punch_time);
        if (pMin < minTime) {
          minTime = pMin;
          selectedPunch = punch;
        }
      }

      const attendance = selectedPunch ? 'P' : 'A';
      const punchtime = selectedPunch ? selectedPunch.punch_time : null;
      const weekday = getWeekday(sessionDateISO);

      // Create attendance record
      // We use finding a punch or purely absence based on schedule
      await SportsAttendance.create({
        stu_num: stuNum,
        student_name: student_name,
        sports_course: sports_course,
        coach_name: coach_name,
        term: term,
        punchdate: sessionDateDDMMYYYY, // Storing as DD-MM-YYYY as per original likely intent
        punchtime: punchtime,
        weekday: weekday,
        attendance: attendance,
      });
    }
  }

  logger.info({ stuNum }, 'Completed rebuilding attendance for student');
}


async function generateSportsAttendance() {
  try {
    logger.info('Running generation for sports attendance...');


    const lastSyncKey = 'lastSyncSportsAttendance';
    let lastSync = await redisClient.get(lastSyncKey);
    if (!lastSync) {
      lastSync = '1970-01-01T00:00:00.000Z'; // Distant past for initial full sync
    }

    // Get changed punches (new or updated)
    const changedPunches = await SportsAttDeviceLog1Part1.findAll({
      where: {
        [Op.or]: [
          { created_at: { [Op.gt]: lastSync } },
          { updated_at: { [Op.gt]: lastSync } },
        ],
      },
      attributes: ['stu_num'],
      raw: true,
    });

    // Get changed schedules
    const changedSchedules = await SportsStudentUniqueSchedule.findAll({
      where: {
        updated_at: { [Op.gt]: lastSync },
      },
      attributes: ['stu_num'],
      raw: true,
    });

    // Get changed registrations (Add/Drop)
    const changedRegistrations = await SportsRegisteredStudents.findAll({
      where: {
        [Op.or]: [
          { created_at: { [Op.gt]: lastSync } },
          { updated_at: { [Op.gt]: lastSync } },
        ],
      },
      attributes: ['stu_num'],
      raw: true,
    });

    // Collect unique affected stu_nums
    const affectedStuNums = [...new Set([
      ...changedPunches.map(p => p.stu_num?.trim()).filter(Boolean),
      ...changedSchedules.map(s => s.stu_num?.trim()).filter(Boolean),
      ...changedRegistrations.map(r => r.stu_num?.trim()).filter(Boolean),
    ])];

    if (affectedStuNums.length === 0) {
      logger.info('No changes detected. Skipping generation.');
      return;
    }


    logger.info({ count: affectedStuNums.length }, 'Rebuilding attendance for unique students...');


    for (const stuNum of affectedStuNums) {
      await rebuildAttendanceForStudent(stuNum);
    }

    // Update last sync timestamp
    const now = new Date().toISOString();
    await redisClient.set(lastSyncKey, now);
    logger.info({ now }, 'Generation complete');
  } catch (error) {
    logger.error(error, 'Error in generateSportsAttendance');
  }
}


async function startCronJob() {
  logger.info('Cron job started: Generating sports attendance every 2 minutes.');


  // On start/restart, force full sync by deleting lastSync key and running once
  const lastSyncKey = 'lastSyncSportsAttendance';
  await redisClient.del(lastSyncKey);
  await generateSportsAttendance(); // Run full sync immediately on start

  // Schedule every 2 minutes
  cron.schedule('*/2 * * * *', generateSportsAttendance, {
    timezone: 'Asia/Kolkata',
  });
}

module.exports = startCronJob;