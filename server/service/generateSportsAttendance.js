// server/service/generateSportsAttendance.js
const cron = require('node-cron');
const { Op } = require('sequelize');// ← needed for transactions; adjust path to your sequelize instance
const SportsRegisteredStudents = require('../models/SportsRegisteredStudents');
const SportsAttDeviceLog1Part1 = require('../models/SportsAttDeviceLog1Part1');
const SportsStudentUniqueSchedule = require('../models/SportsStudentUniqueSchedule');
const SportsAttendance = require('../models/SportsAttendance');
const SportsAttendanceOverride = require('../models/SportsAttendanceOverride');
const SportsGradeOverride = require('../models/SportsGradeOverride');
const SportsSpecialExemption = require('../models/SportsSpecialExemption');
const SportsLoadedAttendance = require('../models/SportsLoadedAttendance');
const SportsMasterClassAttendanceBoost = require('../models/SportsMasterClassAttendanceBoost');
const SportsMasterClassRegistration = require('../models/SportsMasterClassRegistration');
const SportsCourseSetup = require('../models/SportsCourseSetup');
const redisClient = require('../utils/redisClient');
require('dotenv').config();
const logger = require('../utils/logger');

// ─── Concurrency guard ────────────────────────────────────────────────────────
// Prevents a new cron tick from starting while the previous one is still running.
// Without this, a slow run (e.g. 50 students) would overlap with the next 2-min tick,
// causing simultaneous destroys and creates on the same student rows.
let isRunning = false;
// ─────────────────────────────────────────────────────────────────────────────

// ─── Helper functions ─────────────────────────────────────────────────────────

function timeToMinutes(timeStr) {
  if (!timeStr) return null;
  const [h, m] = timeStr.split(':').map(Number);
  return h * 60 + m;
}

function parseDate(dateStr) {
  // Parses DD-MM-YYYY → JS Date (local time, no UTC shift)
  const [d, m, y] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d);
}

// Convert YYYY-MM-DD → DD-MM-YYYY using pure string manipulation.
// Deliberately avoids new Date() to prevent UTC-midnight → local-day-shift bugs
// on servers in timezones behind UTC. Safe on IST and everywhere else.
function formatDateToDDMMYYYY(dateStr) {
  if (!dateStr) return null;
  const [y, m, d] = dateStr.split('-');
  return `${d}-${m}-${y}`;
}

function getWeekday(dateStr) {
  // dateStr expected as YYYY-MM-DD (ISO) from Sequelize DATEONLY
  let date = new Date(dateStr);
  if (isNaN(date.getTime())) {
    date = parseDate(dateStr); // fallback for DD-MM-YYYY
  }
  return date.toLocaleDateString('en-US', { weekday: 'long' });
}

// ─────────────────────────────────────────────────────────────────────────────

/**
 * Rebuilds attendance for a single student.
 *
 * Fixes applied vs original:
 *  1. Transaction: destroy + bulkCreate are wrapped in a single transaction.
 *     If anything fails mid-way, the entire operation rolls back — the student
 *     never ends up with partial or missing attendance.
 *  2. Batched queries: unique schedules and course sessions are fetched in
 *     bulk (one query each) then looked up in memory, eliminating the N+1
 *     query pattern inside the registrations loop.
 *  3. bulkCreate: individual per-session `create` calls replaced with a single
 *     `bulkCreate` per student, dramatically reducing DB round trips.
 */
async function rebuildAttendanceForStudent(stuNum) {
  logger.info({ stuNum }, 'Rebuilding attendance for student');

  // ── Fetch all data for this student up front (outside the transaction) ──────
  // These are reads — no need to hold a write transaction open during them.

  const registrations = await SportsRegisteredStudents.findAll({
    where: { stu_num: stuNum },
    raw: true,
  });

  // Fetch loaded attendance records (for courses conducted off-campus)
  let loadedAttendances = [];
  try {
    loadedAttendances = await SportsLoadedAttendance.findAll({
      where: { stu_num: stuNum, is_active: true },
      raw: true,
    });
  } catch (err) {
    logger.warn({ stuNum, err: err.message }, 'Failed to fetch loaded attendances');
  }

  if (registrations.length === 0 && loadedAttendances.length === 0) {
    logger.info({ stuNum }, 'No registrations or loaded attendance found for student. Skipping.');
    return;
  }

  // All punches for this student, grouped by date for O(1) lookup
  const allPunches = await SportsAttDeviceLog1Part1.findAll({
    where: { stu_num: stuNum },
    raw: true,
  });

  const punchesByDate = allPunches.reduce((acc, punch) => {
    const date = punch.punch_date;
    if (!acc[date]) acc[date] = [];
    acc[date].push(punch);
    return acc;
  }, {});

  // BATCH: Fetch all unique schedules for this student in one query,
  // then build a lookup map keyed by "course||term".
  const allUniqueScheds = await SportsStudentUniqueSchedule.findAll({
    where: { stu_num: stuNum },
    raw: true,
  });
  const schedMap = allUniqueScheds.reduce((acc, s) => {
    acc[`${s.sports_course}||${s.term}`] = s;
    return acc;
  }, {});

  // Map of loaded attendances for quick lookup
  const loadedMap = loadedAttendances.reduce((acc, item) => {
    acc[item.sports_course] = item;
    acc[`${item.sports_course}||${item.term}`] = item;
    return acc;
  }, {});

  // Combine course/term pairs from both registrations and loaded attendances
  const allCoursePairs = [
    ...registrations.map(r => ({ sports_course: r.sports_course, term: r.term })),
    ...loadedAttendances.map(l => ({ sports_course: l.sports_course, term: l.term || 1 })),
  ];
  const uniqueCoursePairs = Array.from(new Set(allCoursePairs.map(cp => `${cp.sports_course}||${cp.term}`)))
    .map(key => {
      const [sports_course, term] = key.split('||');
      return { sports_course, term };
    });

  const allSessions = uniqueCoursePairs.length > 0 ? await SportsCourseSetup.findAll({
    where: {
      [Op.or]: uniqueCoursePairs.map(ct => ({
        sports_course: ct.sports_course,
      })),
      date: { [Op.lte]: new Date() }, // Never include future sessions
    },
    raw: true,
    order: [['date', 'ASC']],
  }) : [];

  // Group sessions by "course||term" as well as "course"
  const sessionsMap = allSessions.reduce((acc, s) => {
    const key = `${s.sports_course}||${s.term}`;
    if (!acc[key]) acc[key] = [];
    acc[key].push(s);
    if (!acc[s.sports_course]) acc[s.sports_course] = [];
    acc[s.sports_course].push(s);
    return acc;
  }, {});

  // ── Fetch active attendance overrides to consider during percentage calculation and skips ──
  const activeOverrides = await SportsAttendanceOverride.findAll({
    where: { stu_num: stuNum, is_active: true },
    attributes: ['sports_course', 'term', 'punchdate'],
    raw: true,
  });
  const overrideKeys = new Set(
    activeOverrides.map(o => `${o.sports_course}||${o.term}||${o.punchdate}`)
  );

  // ── Fetch active grade overrides for this student ─────────────────────────
  const activeGradeOverrides = await SportsGradeOverride.findAll({
    where: { stu_num: stuNum, is_active: true },
    raw: true,
  });
  const gradeOverrideMap = activeGradeOverrides.reduce((acc, go) => {
    acc[`${go.sports_course}||${go.term}`] = go.new_grade;
    return acc;
  }, {});

  // ── Fetch active special exemptions (Sports Director / SportsSuperAdmin) ──
  let activeSpecialExemptions = [];
  try {
    activeSpecialExemptions = await SportsSpecialExemption.findAll({
      where: { stu_num: stuNum, is_active: true },
      raw: true,
    });
  } catch (exErr) {
    logger.warn({ stuNum, err: exErr.message }, 'Failed to fetch special exemptions in attendance generator');
  }
  const specialExemptionMap = activeSpecialExemptions.reduce((acc, ex) => {
    acc[`${ex.sports_course}||${ex.term}`] = ex;
    return acc;
  }, {});

  // ── Fetch MasterClass boosts for this student ─────────────────────────────
  let mcBoosts = [];
  try {
    mcBoosts = await SportsMasterClassAttendanceBoost.findAll({
      where: { stu_num: stuNum, attended: true },
      include: [{
        model: SportsMasterClassRegistration,
        as: 'registration',
        attributes: ['boosted_sport_course'],
      }],
      raw: false,
    });
  } catch (mcErr) {
    logger.warn({ stuNum, err: mcErr.message }, 'Failed to fetch MasterClass boosts in attendance generator');
  }

  const mcBoostByCourse = {};
  mcBoosts.forEach(b => {
    const course = b.boosted_sport_course || b.registration?.boosted_sport_course;
    if (course) {
      mcBoostByCourse[course] = (mcBoostByCourse[course] || 0) + parseFloat(b.boost_percentage || 10);
    }
  });

  // ── Build all attendance records in memory ────────────────────────────────
  // No DB writes yet — we collect everything first, then write atomically.

  const attendanceRecords = [];
  const courseGrades = {}; // schedKey -> grade
  const processedCourseKeys = new Set();

  for (const reg of registrations) {
    const { sports_course, coach_name, term, student_name } = reg;
    const schedKey = `${sports_course}||${term}`;
    processedCourseKeys.add(schedKey);
    processedCourseKeys.add(sports_course);

    const loadedRecord = loadedMap[schedKey] || loadedMap[sports_course];

    if (loadedRecord) {
      // ─────────────────────────────────────────────────────────────────────────
      // BACKGROUND INTELLIGENCE: Date Prediction for Offline/Loaded Attendance
      // For courses conducted outside university without biometric logs.
      // ─────────────────────────────────────────────────────────────────────────
      const P = parseInt(loadedRecord.attended_count, 10) || 0;
      const A = parseInt(loadedRecord.absent_count, 10) || 0;
      const totalSessions = P + A;

      // Retrieve course schedule sessions
      let courseSessions = (sessionsMap[schedKey] || sessionsMap[sports_course] || []).slice();
      const seenDates = new Set();
      courseSessions = courseSessions.filter(s => {
        if (seenDates.has(s.date)) return false;
        seenDates.add(s.date);
        return true;
      });

      // Target session slots: fill exactly P presents and A absents
      const targetCount = totalSessions > 0 ? totalSessions : courseSessions.length;
      const predictedSessions = [];

      for (let i = 0; i < targetCount; i++) {
        let sessionDateISO = null;
        let sessionStartTime = '07:00:00';
        let sessionDay = null;

        if (i < courseSessions.length) {
          sessionDateISO = courseSessions[i].date;
          sessionStartTime = courseSessions[i].start_time || '07:00:00';
          sessionDay = courseSessions[i].day || getWeekday(sessionDateISO);
        } else {
          // If schedule had fewer sessions than total, predict sequential weekly dates
          const baseDateStr = courseSessions.length > 0 
            ? courseSessions[courseSessions.length - 1].date 
            : '2024-08-05';
          const baseDate = new Date(baseDateStr);
          const offsetDays = (i - courseSessions.length + 1) * 7;
          const predDate = new Date(baseDate.getTime() + offsetDays * 24 * 60 * 60 * 1000);
          sessionDateISO = predDate.toISOString().split('T')[0];
          sessionDay = getWeekday(sessionDateISO);
        }

        const isPresent = i < P;
        predictedSessions.push({
          dateISO: sessionDateISO,
          dateDDMMYYYY: formatDateToDDMMYYYY(sessionDateISO),
          punchtime: isPresent ? (sessionStartTime.substring(0, 5)) : null,
          weekday: sessionDay,
          attendance: isPresent ? 'P' : 'A',
        });
      }

      // Compute grade for loaded course
      const basePct = totalSessions > 0 ? (P / totalSessions) * 100 : parseFloat(loadedRecord.attendance_percentage || 0);
      const mcBoost = mcBoostByCourse[sports_course] || 0;
      const specialEx = specialExemptionMap[schedKey] || specialExemptionMap[sports_course];
      const exemptionPct = specialEx ? parseFloat(specialEx.exemption_percentage || 0) : 0;
      const finalPct = Math.min(100, Math.round(basePct + mcBoost + exemptionPct));
      const naturalGrade = finalPct >= 75 ? 'S' : 'U';
      const finalCourseGrade = gradeOverrideMap[schedKey] || naturalGrade;
      courseGrades[schedKey] = finalCourseGrade;

      for (const slot of predictedSessions) {
        attendanceRecords.push({
          stu_num: stuNum,
          student_name: student_name,
          sports_course: sports_course,
          coach_name: coach_name,
          term: term,
          punchdate: slot.dateDDMMYYYY,
          punchtime: slot.punchtime,
          weekday: slot.weekday,
          attendance: slot.attendance,
          grade: finalCourseGrade,
        });
      }

      continue; // Handled via background intelligence!
    }

    const uniqueSched = schedMap[schedKey];
    if (!uniqueSched) {
      logger.info({ stuNum, sports_course }, 'No unique schedule found for student. Skipping.');
      continue;
    }

    // Parse add_drop_date to determine date window for this registration
    let strictStartDate = null;
    let strictEndDate = null;

    if (reg.add_drop_date) {
      const parts = reg.add_drop_date.split(' - ');
      if (parts.length >= 2) {
        const datePart = parts[0];
        const statusPart = parts[1];
        const [d, m, y] = datePart.split('-').map(Number);
        const eventDate = new Date(y, m - 1, d); // Local time — correct for DD-MM-YYYY

        if (statusPart === 'ENROLLED') {
          strictStartDate = eventDate;
        } else if (statusPart === 'DROPPED') {
          strictEndDate = eventDate;
        }
      }
    }

    const currentDateTime = new Date();

    // Filter sessions for this registration in memory using date window
    const courseSessions = (sessionsMap[schedKey] || []).filter(session => {
      const sessionDate = new Date(session.date);
      if (strictStartDate && sessionDate < strictStartDate) return false;
      if (strictEndDate) {
        const effectiveEnd = strictEndDate < currentDateTime ? strictEndDate : currentDateTime;
        if (sessionDate > effectiveEnd) return false;
      }
      return true;
    });

    logger.info(
      { stuNum, sports_course, sessionCount: courseSessions.length },
      'Found valid past sessions for student'
    );

    // First pass: compute course attendance percentage and grade
    let presentSessions = 0;
    const sessionDetails = [];

    for (const session of courseSessions) {
      const sessionDateISO = session.date; // YYYY-MM-DD from Sequelize DATEONLY
      const sessionDateDDMMYYYY = formatDateToDDMMYYYY(sessionDateISO);

      // Look up punches using both formats — handles any DB inconsistency
      const datePunches = punchesByDate[sessionDateDDMMYYYY] || punchesByDate[sessionDateISO] || [];

      // Pick the earliest punch of the day
      let selectedPunch = null;
      let minTime = Infinity;
      for (const punch of datePunches) {
        const pMin = timeToMinutes(punch.punch_time);
        if (pMin !== null && pMin < minTime) {
          minTime = pMin;
          selectedPunch = punch;
        }
      }

      const isOverriddenPresent = overrideKeys.has(`${sports_course}||${term}||${sessionDateDDMMYYYY}`);
      const isPresent = Boolean(selectedPunch || isOverriddenPresent);
      if (isPresent) {
        presentSessions++;
      }

      sessionDetails.push({
        sessionDateISO,
        sessionDateDDMMYYYY,
        selectedPunch,
      });
    }

    const totalSessions = courseSessions.length;
    const basePct = totalSessions > 0 ? (presentSessions / totalSessions) * 100 : 100;
    const mcBoost = mcBoostByCourse[sports_course] || 0;
    const specialEx = specialExemptionMap[schedKey];
    const exemptionPct = specialEx ? parseFloat(specialEx.exemption_percentage || 0) : 0;
    const finalPct = Math.min(100, Math.round(basePct + mcBoost + exemptionPct));
    // Grading logic: 75% or above = "S", below 75% = "U"
    const naturalGrade = finalPct >= 75 ? 'S' : 'U';
    const finalCourseGrade = gradeOverrideMap[schedKey] || naturalGrade;
    courseGrades[schedKey] = finalCourseGrade;

    for (const detail of sessionDetails) {
      attendanceRecords.push({
        stu_num: stuNum,
        student_name: student_name,
        sports_course: sports_course,
        coach_name: coach_name,
        term: term,
        punchdate: detail.sessionDateDDMMYYYY,
        punchtime: detail.selectedPunch ? detail.selectedPunch.punch_time : null,
        weekday: getWeekday(detail.sessionDateISO),
        attendance: detail.selectedPunch ? 'P' : 'A',
        grade: finalCourseGrade,
      });
    }
  }

  // Also process any loaded attendance that wasn't covered in registrations
  for (const loadedRecord of loadedAttendances) {
    const sports_course = loadedRecord.sports_course;
    const term = loadedRecord.term || 1;
    const schedKey = `${sports_course}||${term}`;
    if (processedCourseKeys.has(schedKey) || processedCourseKeys.has(sports_course)) {
      continue;
    }

    const student_name = loadedRecord.student_name || stuNum;
    const coach_name = loadedRecord.coach_name || 'Coach';
    const P = parseInt(loadedRecord.attended_count, 10) || 0;
    const A = parseInt(loadedRecord.absent_count, 10) || 0;
    const totalSessions = P + A;

    let courseSessions = (sessionsMap[schedKey] || sessionsMap[sports_course] || []).slice();
    const seenDates = new Set();
    courseSessions = courseSessions.filter(s => {
      if (seenDates.has(s.date)) return false;
      seenDates.add(s.date);
      return true;
    });

    const targetCount = totalSessions > 0 ? totalSessions : courseSessions.length;
    const predictedSessions = [];

    for (let i = 0; i < targetCount; i++) {
      let sessionDateISO = null;
      let sessionStartTime = '07:00:00';
      let sessionDay = null;

      if (i < courseSessions.length) {
        sessionDateISO = courseSessions[i].date;
        sessionStartTime = courseSessions[i].start_time || '07:00:00';
        sessionDay = courseSessions[i].day || getWeekday(sessionDateISO);
      } else {
        const baseDateStr = courseSessions.length > 0 
          ? courseSessions[courseSessions.length - 1].date 
          : '2024-08-05';
        const baseDate = new Date(baseDateStr);
        const offsetDays = (i - courseSessions.length + 1) * 7;
        const predDate = new Date(baseDate.getTime() + offsetDays * 24 * 60 * 60 * 1000);
        sessionDateISO = predDate.toISOString().split('T')[0];
        sessionDay = getWeekday(sessionDateISO);
      }

      const isPresent = i < P;
      predictedSessions.push({
        dateISO: sessionDateISO,
        dateDDMMYYYY: formatDateToDDMMYYYY(sessionDateISO),
        punchtime: isPresent ? (sessionStartTime.substring(0, 5)) : null,
        weekday: sessionDay,
        attendance: isPresent ? 'P' : 'A',
      });
    }

    const basePct = totalSessions > 0 ? (P / totalSessions) * 100 : parseFloat(loadedRecord.attendance_percentage || 0);
    const mcBoost = mcBoostByCourse[sports_course] || 0;
    const specialEx = specialExemptionMap[schedKey] || specialExemptionMap[sports_course];
    const exemptionPct = specialEx ? parseFloat(specialEx.exemption_percentage || 0) : 0;
    const finalPct = Math.min(100, Math.round(basePct + mcBoost + exemptionPct));
    const naturalGrade = finalPct >= 75 ? 'S' : 'U';
    const finalCourseGrade = gradeOverrideMap[schedKey] || naturalGrade;
    courseGrades[schedKey] = finalCourseGrade;

    for (const slot of predictedSessions) {
      attendanceRecords.push({
        stu_num: stuNum,
        student_name: student_name,
        sports_course: sports_course,
        coach_name: coach_name,
        term: term,
        punchdate: slot.dateDDMMYYYY,
        punchtime: slot.punchtime,
        weekday: slot.weekday,
        attendance: slot.attendance,
        grade: finalCourseGrade,
      });
    }
  }

  // ── Atomic write: destroy old + bulkCreate new inside one transaction ───────
  // If bulkCreate fails for any reason, destroy is rolled back automatically.
  // The student's existing attendance is never left in a wiped state.
  const t = await SportsAttendance.sequelize.transaction();
  try {
    // DESTROY: Skip overridden rows (they stay in the table untouched)
    if (overrideKeys.size > 0) {
      const excludeConditions = activeOverrides.map(o => ({
        [Op.and]: [
          { sports_course: o.sports_course },
          { term: o.term },
          { punchdate: o.punchdate },
        ]
      }));
      await SportsAttendance.destroy({
        where: {
          stu_num: stuNum,
          [Op.not]: { [Op.or]: excludeConditions },
        },
        transaction: t,
      });
    } else {
      // No overrides — original destroy (unchanged)
      await SportsAttendance.destroy({
        where: { stu_num: stuNum },
        transaction: t,
      });
    }

    // BULKCREATE: Filter out records matching override keys (those rows are preserved)
    const recordsToCreate = attendanceRecords.filter(rec => {
      const key = `${rec.sports_course}||${rec.term}||${rec.punchdate}`;
      return !overrideKeys.has(key);
    });

    if (recordsToCreate.length > 0) {
      await SportsAttendance.bulkCreate(recordsToCreate, { transaction: t });
    }

    // Also update grade on preserved override rows for this student
    for (const reg of registrations) {
      const schedKey = `${reg.sports_course}||${reg.term}`;
      const courseGrade = courseGrades[schedKey];
      if (courseGrade) {
        await SportsAttendance.update(
          { grade: courseGrade },
          {
            where: { stu_num: stuNum, sports_course: reg.sports_course, term: reg.term },
            transaction: t,
          }
        );
      }
    }

    await t.commit();
    const skippedCount = overrideKeys.size;
    logger.info(
      { stuNum, recordCount: recordsToCreate.length, skippedOverrides: skippedCount },
      'Completed rebuilding attendance for student'
    );
  } catch (err) {
    await t.rollback();
    logger.error({ stuNum, err }, 'Transaction rolled back — student attendance left unchanged');
    throw err; // Re-throw so the caller knows this student failed
  }
}

// ─────────────────────────────────────────────────────────────────────────────

async function generateSportsAttendance() {
  // ── Concurrency guard ────────────────────────────────────────────────────
  // If the previous run is still in progress, skip this tick entirely.
  // This prevents overlapping runs from racing on destroy + create for the
  // same student rows when a sync takes longer than the 2-minute interval.
  if (isRunning) {
    logger.warn('generateSportsAttendance is still running from previous tick. Skipping this tick.');
    return;
  }
  isRunning = true;
  // ─────────────────────────────────────────────────────────────────────────

  try {
    logger.info('Running generation for sports attendance...');

    const lastSyncKey = 'lastSyncSportsAttendance';
    let lastSync = await redisClient.get(lastSyncKey);
    if (!lastSync) {
      lastSync = '1970-01-01T00:00:00.000Z'; // First-ever run: full sync
    }

    // Get changed punches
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

    // Get changed loaded attendance records (Google Sheet syncs)
    let changedLoaded = [];
    try {
      changedLoaded = await SportsLoadedAttendance.findAll({
        where: {
          [Op.or]: [
            { created_at: { [Op.gt]: lastSync } },
            { updated_at: { [Op.gt]: lastSync } },
          ],
        },
        attributes: ['stu_num'],
        raw: true,
      });
    } catch (e) {
      logger.warn({ err: e.message }, 'Failed to check changed loaded attendances in cron');
    }

    // Collect unique affected stu_nums
    const affectedStuNums = [...new Set([
      ...changedPunches.map(p => p.stu_num?.trim()).filter(Boolean),
      ...changedSchedules.map(s => s.stu_num?.trim()).filter(Boolean),
      ...changedRegistrations.map(r => r.stu_num?.trim()).filter(Boolean),
      ...changedLoaded.map(l => l.stu_num?.trim()).filter(Boolean),
    ])];

    if (affectedStuNums.length === 0) {
      logger.info('No changes detected. Skipping generation.');
      return;
    }

    logger.info({ count: affectedStuNums.length }, 'Rebuilding attendance for affected students...');

    for (const stuNum of affectedStuNums) {
      try {
        await rebuildAttendanceForStudent(stuNum);
      } catch (err) {
        // Log and continue — one failed student should not block the rest
        logger.error({ stuNum, err }, 'Failed to rebuild attendance for student. Continuing with others.');
      }
    }

    // Only advance lastSync after all students have been processed
    const now = new Date().toISOString();
    await redisClient.set(lastSyncKey, now);
    logger.info({ now }, 'Generation complete');
  } catch (error) {
    logger.error(error, 'Error in generateSportsAttendance');
  } finally {
    // Always release the lock, even if an error was thrown
    isRunning = false;
  }
}

// ─────────────────────────────────────────────────────────────────────────────

async function startCronJob() {
  if (process.env.DISABLE_NODE_SPORTS_ATTENDANCE_CRON === 'true') {
    logger.info('Node sports attendance generation cron is disabled (handled by Rust sports attendance microservice).');
    return;
  }

  logger.info('Cron job started: Generating sports attendance every 2 minutes.');

  const lastSyncKey = 'lastSyncSportsAttendance';
  const lastSync = await redisClient.get(lastSyncKey);

  if (!lastSync) {
    // Truly first time ever — no prior sync key exists.
    // Run a full sync now so the table is populated before the cron takes over.
    logger.info('No lastSync key found — running initial full sync on startup.');
    await generateSportsAttendance();
  } else {
    // Server restarted (crash, deploy, PM2 restart, etc.) but a prior sync exists.
    // Reuse the existing lastSync so we only process what actually changed since
    // the last successful run — avoids a full rebuild of every student on every restart.
    logger.info({ lastSync }, 'Found existing lastSync — resuming incremental sync from last checkpoint.');
    await generateSportsAttendance();
  }

  // Schedule every 2 minutes (IST)
  cron.schedule('*/2 * * * *', generateSportsAttendance, {
    timezone: 'Asia/Kolkata',
  });
}

/**
 * Checks whether attendance generation is currently running, either
 * in this Node process or in the distributed Rust microservice (via Redis).
 */
async function isSystemRebuilding() {
  if (isRunning) return true;
  try {
    const running = await redisClient.get('attendance:is_running');
    if (running === '1') return true;
    const lock = await redisClient.get('attendance:generation:lock');
    return !!lock;
  } catch (err) {
    return isRunning;
  }
}

/**
 * Returns true if the attendance rebuild is currently running locally.
 */
function isRebuilding() {
  return isRunning;
}

/**
 * Returns a promise that resolves once the current rebuild finishes (locally or in Rust microservice).
 * If no rebuild is running, resolves immediately.
 * Polls every `intervalMs` (default 500ms), times out after `timeoutMs` (default 120s).
 */
async function waitForRebuildComplete(timeoutMs = 120000, intervalMs = 500) {
  const start = Date.now();
  while (await isSystemRebuilding()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('Timed out waiting for attendance rebuild to complete');
    }
    await new Promise(resolve => setTimeout(resolve, intervalMs));
  }
}

module.exports = {
  startCronJob,
  isRebuilding,
  waitForRebuildComplete,
  isSystemRebuilding,
  rebuildAttendanceForStudent,
  generateSportsAttendance,
};