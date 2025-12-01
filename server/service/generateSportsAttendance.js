// server/service/generateSportsAttendance.js
const cron = require('node-cron');
const { Op } = require('sequelize');
const SportsRegisteredStudents = require('../models/SportsRegisteredStudents');
const SportsAttDeviceLog1Part1 = require('../models/SportsAttDeviceLog1Part1');
const SportsStudentUniqueSchedule = require('../models/SportsStudentUniqueSchedule');
const SportsAttendance = require('../models/SportsAttendance'); // New model
const redis = require('redis');
require('dotenv').config();

const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});

redisClient.on('error', (err) => console.error('Redis Client Error:', err));
redisClient.connect();

// Helper functions
function timeToMinutes(timeStr) {
  if (!timeStr) return null;
  const [h, m] = timeStr.split(':').map(Number);
  return h * 60 + m;
}

function isWithinSlot(punchTime, timeSlot) {
  if (!punchTime || !timeSlot) return false;
  const [startStr, endStr] = timeSlot.split('-').map(s => s.trim());
  const startMin = timeToMinutes(startStr);
  const endMin = timeToMinutes(endStr);
  const punchMin = timeToMinutes(punchTime);
  return punchMin >= startMin && punchMin <= endMin;
}

function parseDate(dateStr) {
  const [d, m, y] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function getWeekday(dateStr) {
  const date = parseDate(dateStr);
  return date.toLocaleDateString('en-US', { weekday: 'long' });
}

async function rebuildAttendanceForStudent(stuNum) {
  console.log(`Rebuilding attendance for stu_num: ${stuNum}`);

  // Delete existing attendance for this student
  await SportsAttendance.destroy({
    where: { stu_num: stuNum },
  });

  // Get all registrations for this student
  const registrations = await SportsRegisteredStudents.findAll({
    where: { stu_num: stuNum },
    raw: true,
  });

  if (registrations.length === 0) {
    console.log(`No registrations found for ${stuNum}. Skipping.`);
    return;
  }

  // Get all punches for this student
  const allPunches = await SportsAttDeviceLog1Part1.findAll({
    where: { stu_num: stuNum },
    raw: true,
  });

  // Group punches by date for efficiency
  const punchesByDate = allPunches.reduce((acc, punch) => {
    const date = punch.punch_date;
    if (!acc[date]) acc[date] = [];
    acc[date].push(punch);
    return acc;
  }, {});

  // Process each registration (course)
  for (const reg of registrations) {
    const { sports_course, coach_name, term, student_name } = reg;

    // Get the unique schedule for this course
    const uniqueSched = await SportsStudentUniqueSchedule.findOne({
      where: {
        stu_num: stuNum,
        sports_course: sports_course,
        term: term,
      },
      raw: true,
    });

    if (!uniqueSched || !uniqueSched.schedule) {
      console.log(`No schedule found for ${stuNum} - ${sports_course} (term ${term}). Skipping.`);
      continue;
    }

    const { schedule, time_slot } = uniqueSched;

    // Loop through each day and its dates
    for (const [day, dates] of Object.entries(schedule)) {
      for (const dateStr of dates) {
        // Get punches for this date
        const datePunches = punchesByDate[dateStr] || [];

        // Find the earliest punch within time_slot
        let selectedPunch = null;
        let minTime = Infinity;
        for (const punch of datePunches) {
          if (isWithinSlot(punch.punch_time, time_slot)) {
            const pMin = timeToMinutes(punch.punch_time);
            if (pMin < minTime) {
              minTime = pMin;
              selectedPunch = punch;
            }
          }
        }

        const attendance = selectedPunch ? 'P' : 'A';
        const punchtime = selectedPunch ? selectedPunch.punch_time : null;
        const weekday = getWeekday(dateStr);

        // Create attendance record
        await SportsAttendance.create({
          stu_num: stuNum,
          student_name: student_name,
          sports_course: sports_course,
          coach_name: coach_name,
          term: term,
          punchdate: dateStr,
          punchtime: punchtime,
          weekday: weekday,
          attendance: attendance,
        });
      }
    }
  }

  console.log(`Completed rebuilding attendance for ${stuNum}`);
}

async function generateSportsAttendance() {
  try {
    console.log('Running generation for sports attendance...');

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

    // Collect unique affected stu_nums
    const affectedStuNums = [...new Set([
      ...changedPunches.map(p => p.stu_num?.trim()).filter(Boolean),
      ...changedSchedules.map(s => s.stu_num?.trim()).filter(Boolean),
    ])];

    if (affectedStuNums.length === 0) {
      console.log('No changes detected. Skipping generation.');
      return;
    }

    console.log(`Rebuilding attendance for ${affectedStuNums.length} unique students...`);

    for (const stuNum of affectedStuNums) {
      await rebuildAttendanceForStudent(stuNum);
    }

    // Update last sync timestamp
    const now = new Date().toISOString();
    await redisClient.set(lastSyncKey, now);
    console.log(`Generation complete. Last sync: ${now}`);
  } catch (error) {
    console.error('Error in generateSportsAttendance:', error);
  }
}

async function startCronJob() {
  console.log('Cron job started: Generating sports attendance every 30 minutes from 6 AM to 10 PM.');

  // On start/restart, force full sync by deleting lastSync key and running once
  const lastSyncKey = 'lastSyncSportsAttendance';
  await redisClient.del(lastSyncKey);
  await generateSportsAttendance(); // Run full sync immediately on start

  // Schedule every 30 minutes between 6 AM and 10 PM (hours 6-22, minutes 0 and 30)
  cron.schedule('0,30 6-22 * * *', generateSportsAttendance, {
    timezone: 'Asia/Kolkata',
  });
}

module.exports = startCronJob;