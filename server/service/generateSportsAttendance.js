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
const SportsClassCancellation = require('../models/SportsClassCancellation');
const HolidayList = require('../models/HolidayList');
const redisClient = require('../utils/redisClient');
const {
  toISODate,
  getHolidayScheduleKeys,
} = require('./sportsHolidayService');
require('dotenv').config();
const logger = require('../utils/logger');
const { createSyncCoalescer, subscribeSyncRequests } = require('./attendanceSyncTrigger');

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
  // If Rust is configured as the active driver, delegate rebuild to the Rust microservice
  if (process.env.DISABLE_NODE_SPORTS_ATTENDANCE_CRON === 'true') {
    logger.info({ stuNum }, '[SportsAttendance] Driver is RUST (DISABLE_NODE_SPORTS_ATTENDANCE_CRON=true) — delegating rebuild to Rust microservice');
    const rustSportsAttendanceProxy = require('./rustSportsAttendanceProxy');
    return await rustSportsAttendanceProxy.triggerRebuild(stuNum);
  }

  logger.info({ stuNum }, 'Rebuilding attendance for student (Node attendance builder)');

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
  // Combine course/term pairs from both registrations and loaded attendances
  const allCoursePairs = [
    ...registrations.map(r => ({ sports_course: r.sports_course, term: r.term })),
    ...loadedAttendances.map(l => ({ sports_course: l.sports_course, term: l.term })),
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

  const holidays = await HolidayList.findAll({ raw: true });
  const cancelledScheduleKeys = getHolidayScheduleKeys(allSessions, holidays);
  const isCancelledSchedule = (course, term, date) => cancelledScheduleKeys.has(
    `${course}||${Number(term)}||${toISODate(date)}`
  );

  // ── Fetch active class cancellations (ALL students or INDIVIDUAL for this student) ──
  let classCancellations = [];
  try {
    classCancellations = await SportsClassCancellation.findAll({
      where: {
        is_active: true,
        [Op.or]: [
          { cancellation_scope: 'ALL' },
          { cancellation_scope: 'INDIVIDUAL', stu_num: stuNum },
        ],
      },
      raw: true,
    });
  } catch (cancelErr) {
    logger.warn({ stuNum, err: cancelErr.message }, 'Failed to fetch class cancellations in attendance generator');
  }

  const isClassCancelledForStudent = (course, term, date) => {
    const isoDate = toISODate(date);
    const ddmmyyyy = formatDateToDDMMYYYY(isoDate);
    return classCancellations.some(c => {
      const matchCourse = (c.sports_course || '').trim() === (course || '').trim();
      const matchTerm = Number(c.term) === Number(term);
      const matchDate = (c.cancellation_date === isoDate || c.punchdate === ddmmyyyy);
      if (!matchCourse || !matchTerm || !matchDate) return false;
      if (c.cancellation_scope === 'ALL') return true;
      if (c.cancellation_scope === 'INDIVIDUAL' && (c.stu_num || '').trim() === stuNum.trim()) return true;
      return false;
    });
  };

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
      const key = `${course}||${b.term}`;
      mcBoostByCourse[key] = (mcBoostByCourse[key] || 0) + parseFloat(b.boost_percentage || 10);
    }
  });

  // ── Build all attendance records in memory ────────────────────────────────
  // No DB writes yet — we collect everything first, then write atomically.

  const attendanceRecords = [];
  const courseGrades = {}; // schedKey -> grade
  const processedCourseKeys = new Set();

  // ─────────────────────────────────────────────────────────────────────────
  // PHASE 1: Process LOADED attendance FIRST (external/offline courses).
  //          These always take priority since they represent manually-verified
  //          attendance from Google Sheet and must NEVER be lost during rebuild.
  // ─────────────────────────────────────────────────────────────────────────
  for (const loadedRecord of loadedAttendances) {
    const sports_course = (loadedRecord.sports_course || '').trim();
    const term = loadedRecord.term;
    if (!Number.isFinite(Number(term)) || Number(term) <= 0) {
      throw new Error(`Loaded attendance for ${stuNum} / ${sports_course} has an invalid term.`);
    }
    const schedKey = `${sports_course}||${term}`;

    // Mark as processed so the registration loop doesn't overwrite with biometric data
    processedCourseKeys.add(schedKey);

    // Try to find matching registration for metadata (coach name, student name)
    const matchingReg = registrations.find(r =>
      (r.sports_course || '').trim() === sports_course && Number(r.term) === Number(term)
    );

    const student_name = matchingReg?.student_name || loadedRecord.student_name || stuNum;
    const coach_name = matchingReg?.coach_name || loadedRecord.coach_name || 'External Coach';

    const recordedPresent = parseInt(loadedRecord.attended_count, 10) || 0;
    const recordedAbsent = parseInt(loadedRecord.absent_count, 10) || 0;
    const scheduledSessions = [
      ...new Map(
        (sessionsMap[schedKey] || sessionsMap[sports_course] || [])
          .map(session => [session.date, session])
      ).values(),
    ];
    const cancelledSessionCount = scheduledSessions.filter(session =>
      isCancelledSchedule(sports_course, term, session.date) || isClassCancelledForStudent(sports_course, term, session.date)
    ).length;
    const totalSessions = Math.max(0, recordedPresent + recordedAbsent - cancelledSessionCount);
    const P = Math.min(recordedPresent, totalSessions);
    const A = totalSessions - P;

    if (totalSessions === 0) {
      logger.info({ stuNum, sports_course }, 'Loaded attendance has 0 sessions. Skipping prediction.');
      continue;
    }

    // ─────────────────────────────────────────────────────────────────────────
    // BACKGROUND INTELLIGENCE: Date Prediction for Offline/Loaded Attendance
    // For courses conducted outside university without biometric logs.
    // Generates calendar-friendly dates so loaded attendance blends seamlessly
    // with regular timetable-based courses in exports and UI.
    // ─────────────────────────────────────────────────────────────────────────

    // Retrieve available course schedule sessions (may be empty for external courses)
    let courseSessions = (sessionsMap[schedKey] || sessionsMap[sports_course] || [])
      .filter(session => !isCancelledSchedule(sports_course, term, session.date) && !isClassCancelledForStudent(sports_course, term, session.date))
      .slice();
    const seenDates = new Set();
    courseSessions = courseSessions.filter(s => {
      if (seenDates.has(s.date)) return false;
      seenDates.add(s.date);
      return true;
    });

    const targetCount = totalSessions;
    const predictedSessions = [];

    // Calculate a sensible academic-year base date for prediction fallback.
    // Use current academic year start (August 1) instead of hardcoded 2024.
    const now = new Date();
    const academicYear = now.getMonth() >= 7 ? now.getFullYear() : now.getFullYear() - 1;
    const fallbackBaseDate = `${academicYear}-08-01`;

    for (let i = 0; i < targetCount; i++) {
      let sessionDateISO = null;
      let sessionStartTime = '07:00:00';
      let sessionDay = null;

      if (i < courseSessions.length) {
        // Use real course setup dates when available
        sessionDateISO = courseSessions[i].date;
        sessionStartTime = courseSessions[i].start_time || '07:00:00';
        sessionDay = courseSessions[i].day || getWeekday(sessionDateISO);
      } else {
        // Predict sequential weekly dates from the last real session or academic year start
        const baseDateStr = courseSessions.length > 0
          ? courseSessions[courseSessions.length - 1].date
          : fallbackBaseDate;
        const baseDate = new Date(baseDateStr);
        const offsetDays = (i - courseSessions.length + 1) * 7;
        const predDate = new Date(baseDate.getTime() + offsetDays * 24 * 60 * 60 * 1000);
        // Cap predicted dates to today (never predict future sessions)
        if (predDate > now) break;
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
    const mcBoost = mcBoostByCourse[schedKey] || 0;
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

    logger.info(
      { stuNum, sports_course, predictedCount: predictedSessions.length, P, A },
      'Generated loaded attendance with predicted dates'
    );
  }

  // ─────────────────────────────────────────────────────────────────────────
  // PHASE 2: Process REGISTRATIONS (biometric-tracked courses).
  //          Skip any course already handled by loaded attendance above.
  // ─────────────────────────────────────────────────────────────────────────
  for (const reg of registrations) {
    const { sports_course, coach_name, term, student_name } = reg;
    const schedKey = `${sports_course}||${term}`;

    // If this course was already handled by loaded attendance, skip biometric processing
    if (processedCourseKeys.has(schedKey)) {
      continue;
    }
    processedCourseKeys.add(schedKey);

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
      if (isCancelledSchedule(sports_course, term, session.date)) return false;
      if (isClassCancelledForStudent(sports_course, term, session.date)) return false;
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
    const mcBoost = mcBoostByCourse[schedKey] || 0;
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

  // ── Atomic write: destroy old + bulkCreate new inside one transaction ───────
  // If bulkCreate fails for any reason, destroy is rolled back automatically.
  // The student's existing attendance is never left in a wiped state.
  const t = await SportsAttendance.sequelize.transaction();
  try {
    // DESTROY: Skip overridden rows (they stay in the table untouched)
    if (overrideKeys.size > 0) {
      const excludeConditions = activeOverrides
        .filter(o => !isCancelledSchedule(o.sports_course, o.term, toISODate(o.punchdate)))
        .map(o => ({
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
  // Guard: if Rust is the active driver, do not run Node attendance generation
  if (process.env.DISABLE_NODE_SPORTS_ATTENDANCE_CRON === 'true') {
    logger.info('[SportsAttendance] Node attendance generation is dormant (DISABLE_NODE_SPORTS_ATTENDANCE_CRON=true). Handled by Rust microservice.');
    return;
  }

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

    // Get changed class cancellations
    let changedCancellations = [];
    const cancellationStuNums = [];
    try {
      changedCancellations = await SportsClassCancellation.findAll({
        where: {
          [Op.or]: [
            { created_at: { [Op.gt]: lastSync } },
            { updated_at: { [Op.gt]: lastSync } },
          ],
        },
        raw: true,
      });

      for (const cancel of changedCancellations) {
        if (cancel.cancellation_scope === 'INDIVIDUAL' && cancel.stu_num) {
          cancellationStuNums.push(cancel.stu_num.trim());
        } else if (cancel.cancellation_scope === 'ALL') {
          // Query all students enrolled in this course & term
          const enrolled = await SportsRegisteredStudents.findAll({
            where: {
              sports_course: cancel.sports_course,
              term: cancel.term,
            },
            attributes: ['stu_num'],
            raw: true,
          });
          enrolled.forEach(s => {
            if (s.stu_num) cancellationStuNums.push(s.stu_num.trim());
          });
        }
      }
    } catch (cErr) {
      logger.warn({ err: cErr.message }, 'Failed to check changed cancellations in cron');
    }

    // Collect unique affected stu_nums
    const affectedStuNums = [...new Set([
      ...changedPunches.map(p => p.stu_num?.trim()).filter(Boolean),
      ...changedSchedules.map(s => s.stu_num?.trim()).filter(Boolean),
      ...changedRegistrations.map(r => r.stu_num?.trim()).filter(Boolean),
      ...changedLoaded.map(l => l.stu_num?.trim()).filter(Boolean),
      ...cancellationStuNums.filter(Boolean),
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

    // Tell open dashboards the data changed (through the Redis emitter when running as the worker role).
    try {
      require('../socket').getIo().emit('sportsAttendanceUpdated', { count: affectedStuNums.length, at: now });
    } catch (e) {
      logger.warn({ err: e.message }, 'sportsAttendanceUpdated not emitted');
    }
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
    logger.info('[SportsAttendance] Driver is RUST microservice (DISABLE_NODE_SPORTS_ATTENDANCE_CRON=true). Node sports attendance cron is dormant.');
    return;
  }

  logger.info('[SportsAttendance] Driver is NODE attendance builder (DISABLE_NODE_SPORTS_ATTENDANCE_CRON=false). Starting cron every minute + instant trigger.');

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

  // Safety net every minute (IST): catches writes nobody announced (sheet imports, Rust services, manual SQL).
  cron.schedule('* * * * *', generateSportsAttendance, {
    timezone: 'Asia/Kolkata',
  });

  // Instant path: Add/Drop (API) and new biometric punches (sports_sync.py) publish a request on Redis; run the same
  // incremental rebuild within ~1 s. Debounced, never overlaps a running rebuild.
  const coalescer = createSyncCoalescer({
    run: generateSportsAttendance, isBusy: () => isRunning, debounceMs: 1000, log: logger,
  });
  subscribeSyncRequests(redisClient, () => coalescer.request(), logger)
    .then(() => logger.info('[SportsAttendance] listening for instant sync requests'))
    .catch((e) => logger.warn({ err: e.message }, '[SportsAttendance] instant trigger unavailable; cron covers it'));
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
