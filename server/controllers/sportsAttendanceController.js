/// server/controllers/sportsAttendanceController.js
const { Op, fn, col, Sequelize } = require('sequelize');
const redisClient = require('../utils/redisClient');
const SportsAttendance = require('../models/SportsAttendance');
const SportsAttendanceOverride = require('../models/SportsAttendanceOverride');
const SportsGradeOverride = require('../models/SportsGradeOverride');
const SportsSpecialExemption = require('../models/SportsSpecialExemption');
const SportsRegisteredStudents = require('../models/SportsRegisteredStudents');
const SportsLoadedAttendance = require('../models/SportsLoadedAttendance');
const SportsCourseSetup = require('../models/SportsCourseSetup');
const SportsClassCancellation = require('../models/SportsClassCancellation');
const HolidayList = require('../models/HolidayList');
const SportsMasterClassAttendanceBoost = require('../models/SportsMasterClassAttendanceBoost');
const SportsMasterClassEvent = require('../models/SportsMasterClassEvent');
const SportsMasterClassRegistration = require('../models/SportsMasterClassRegistration');
const SportsMasterClassPaymentProcessing = require('../models/SportsMasterClassPaymentProcessing');
const { google } = require('googleapis');
const { OAuth2Client } = require('google-auth-library');
const { parseSportsTerm } = require('../utils/sportsTerm');
const {
  toISODate,
  isDateInHolidayRange,
  getHolidayScheduleKeys,
  isCancelledScheduledAttendance,
} = require('../service/sportsHolidayService');
const { isRebuilding, waitForRebuildComplete } = require('../service/generateSportsAttendance');
require('dotenv').config();

const SPORTS_WORKBOOK_ID = '1xEXmdzQXYjnxtqgs8hmmcw6o_RNZWdaKkh3w8FUSINI';
const SPORTS_EXEMPTION_SHEET = 'SportsSpecialExcemption';

// ─── Hardcoded override reasons ──────────────────────────────────────────────
const OVERRIDE_REASONS = {
  MEDICAL: 'Medical exemption',
  FINGERPRINT: 'Fingerprint did not work',
  DEVICE_ERROR: 'Biometric device error',
  LATE_ARRIVAL: 'Student arrived late (after punch window)',
  OTHER: 'Other',
};
const ALLOWED_OVERRIDE_ROLES = ['admin', 'SportsFaculty', 'SportsVisitingFaculty', 'SportsSuperAdmin'];
const ALLOWED_EXEMPTION_ROLES = ['admin', 'SportsSuperAdmin'];

const getCurrentISTDate = () => {
  const formatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' });
  return formatter.format(new Date());
};

function parseDate(dateStr) {
  if (!dateStr) return null;
  const [d, m, y] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d);
}

// Helper: Parse DD-MM-YYYY for add_drop_date
function parseAddDropDate(dateStr) {
  if (!dateStr) return null;
  const [d, m, y] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d);
}

// Helper: Parse sports_course
function parseSportsCourse(courseStr) {
  if (!courseStr) return {};
  const parts = courseStr.split('-');
  return {
    course_code: parts[0] || '',
    section: parts[1] || '',
    academic_year: parts[2] || '',
    sport_name: parts[3] || '',
  };
}

function normalizeSheetHeader(header) {
  return String(header || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
}

function exemptionKey(stuNum, sportsCourse, term) {
  return `${String(stuNum || '').trim()}_${String(sportsCourse || '').trim()}_${parseSportsTerm(term)}`;
}

async function getSportsGoogleSheetsClient() {
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
    const error = new Error('Missing GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET in server environment.');
    error.statusCode = 500;
    throw error;
  }

  const tokenRows = await SportsAttendance.sequelize.query(
    `SELECT refresh_token
     FROM app.users
     WHERE email = :email AND refresh_token IS NOT NULL
     ORDER BY id DESC
     LIMIT 1`,
    {
      replacements: { email: 'sandeep.yadav@flame.edu.in' },
      type: Sequelize.QueryTypes.SELECT,
    }
  );
  if (!tokenRows[0]?.refresh_token) {
    const error = new Error('Unable to locate valid Google OAuth credentials with refresh token in the system.');
    error.statusCode = 400;
    throw error;
  }

  const oauthClient = new OAuth2Client(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET
  );
  oauthClient.setCredentials({ refresh_token: tokenRows[0].refresh_token });
  try {
    await oauthClient.getAccessToken();
  } catch (authError) {
    const error = new Error(`Failed to refresh Google OAuth token: ${authError.message}`);
    error.statusCode = 401;
    throw error;
  }

  return google.sheets({ version: 'v4', auth: oauthClient });
}

function buildSpecialExemptionRecord(item, exemptionPercentage, comment, user, basePercentage, masterClassBoost) {
  const stuNum = String(item.stu_num || '').trim();
  const sportsCourse = String(item.sports_course || '').trim();
  const term = parseSportsTerm(item.term);
  if (!stuNum || !sportsCourse || !term) {
    throw new Error('Each exemption must include a student ID, sports course, and valid term.');
  }
  const originalPercentage = Math.min(100, Math.round(Math.round(basePercentage) + masterClassBoost));
  const originalGrade = originalPercentage >= 75 ? 'S' : 'U';
  const finalPercentage = Math.min(100, Math.round(originalPercentage + exemptionPercentage));
  const newGrade = finalPercentage >= 75 ? 'S' : 'U';

  return {
    stu_num: stuNum,
    student_name: item.student_name || 'Student',
    sports_course: sportsCourse,
    term,
    coach_name: item.coach_name || null,
    original_percentage: originalPercentage,
    exemption_percentage: exemptionPercentage,
    final_percentage: finalPercentage,
    original_grade: originalGrade,
    new_grade: newGrade,
    comment,
    is_active: true,
    exempted_by_user_id: user.userId || user.id || 0,
    exempted_by_username: user.username || user.employeeName || 'Sports Director',
    exempted_by_role: user.role || 'SportsSuperAdmin',
    reverted_by_user_id: null,
    reverted_by_username: null,
    reverted_at: null,
    result: { stu_num: stuNum, sports_course: sportsCourse, term, finalPct: finalPercentage, newGrade },
  };
}

async function applySpecialExemptionToStudent(item, exemptionPercentage, comment, user) {
  const stuNum = String(item.stu_num || '').trim();
  const sportsCourse = String(item.sports_course || '').trim();
  const term = parseSportsTerm(item.term);
  if (!stuNum || !sportsCourse || !term) {
    throw new Error('Each exemption must include a student ID, sports course, and valid term.');
  }

  const attendanceRows = await SportsAttendance.findAll({
    where: { stu_num: stuNum, sports_course: sportsCourse, term },
    raw: true,
  });
  const totalSessions = attendanceRows.length;
  const presentSessions = attendanceRows.filter(row => row.attendance === 'P').length;
  const basePercentage = totalSessions > 0 ? (presentSessions / totalSessions) * 100 : 100;
  const masterClassRows = await SportsMasterClassAttendanceBoost.findAll({
    where: {
      stu_num: stuNum,
      boosted_sport_course: sportsCourse,
      term,
      attended: true,
    },
    raw: true,
  });
  const masterClassBoost = masterClassRows.reduce(
    (sum, row) => sum + parseFloat(row.boost_percentage || 10),
    0
  );
  const record = buildSpecialExemptionRecord(
    {
      ...item,
      student_name: item.student_name || attendanceRows[0]?.student_name,
      coach_name: item.coach_name || attendanceRows[0]?.coach_name,
    },
    exemptionPercentage,
    comment,
    user,
    basePercentage,
    masterClassBoost
  );
  const { result } = record;
  delete record.result;

  await SportsSpecialExemption.upsert(record);
  await SportsAttendance.update(
    { grade: result.newGrade },
    { where: { stu_num: stuNum, sports_course: sportsCourse, term } }
  );
  await redisClient.del(`sportsAttendanceStudent:${stuNum}`);

  return result;
}

async function persistSpecialExemptionBatch(records) {
  const chunkSize = 250;
  const transaction = await SportsAttendance.sequelize.transaction();
  try {
    for (let start = 0; start < records.length; start += chunkSize) {
      const chunk = records.slice(start, start + chunkSize);
      await SportsSpecialExemption.bulkCreate(
        chunk.map(({ result, ...record }) => record),
        {
          transaction,
          updateOnDuplicate: [
            'student_name',
            'coach_name',
            'original_percentage',
            'exemption_percentage',
            'final_percentage',
            'original_grade',
            'new_grade',
            'comment',
            'is_active',
            'exempted_by_user_id',
            'exempted_by_username',
            'exempted_by_role',
            'reverted_by_user_id',
            'reverted_by_username',
            'reverted_at',
            'updated_at',
          ],
        }
      );

      const replacements = {};
      const valueRows = chunk.map((record, index) => {
        replacements[`stu_num_${index}`] = record.stu_num;
        replacements[`sports_course_${index}`] = record.sports_course;
        replacements[`term_${index}`] = record.term;
        replacements[`grade_${index}`] = record.new_grade;
        return `(:stu_num_${index}, :sports_course_${index}, :term_${index}, :grade_${index})`;
      });
      await SportsAttendance.sequelize.query(
        `UPDATE app.sports_attendance AS attendance
         SET grade = updates.new_grade
         FROM (VALUES ${valueRows.join(', ')}) AS updates(stu_num, sports_course, term, new_grade)
         WHERE attendance.stu_num = updates.stu_num
           AND attendance.sports_course = updates.sports_course
           AND attendance.term = updates.term`,
        { replacements, transaction }
      );
    }
    await transaction.commit();
  } catch (error) {
    await transaction.rollback();
    throw error;
  }

  const studentKeys = [...new Set(records.map(record => record.stu_num))];
  await Promise.all([
    redisClient.del('sportsAttendanceAll'),
    ...studentKeys.map(stuNum => redisClient.del(`sportsAttendanceStudent:${stuNum}`)),
  ]);
}

// Helper: Build attendance summary for a student-sport combo
function buildSummary(attendances) {
  const total = attendances.length;
  const present = attendances.filter(a => a.attendance === 'P').length;
  const absent = total - present;
  const percentage = total > 0 ? Math.round((present / total) * 100) : 0;
  return { total, present, absent, percentage };
}

async function getCancelledScheduleDetailsForRows(rows) {
  const sportsCourses = [...new Set(rows.map(row => row.sports_course).filter(Boolean))];
  const terms = [...new Set(rows.map(row => Number(row.term)).filter(Number.isFinite))];
  if (!sportsCourses.length || !terms.length) return [];

  const [schedules, holidays] = await Promise.all([
    SportsCourseSetup.findAll({
      where: {
        sports_course: { [Op.in]: sportsCourses },
        term: { [Op.in]: terms },
      },
      attributes: ['sports_course', 'term', 'date'],
      raw: true,
    }),
    HolidayList.findAll({ attributes: ['holiday', 'date', 'end_date'], raw: true }),
  ]);
  return schedules.flatMap(schedule => {
    const date = toISODate(schedule.date);
    const holiday = holidays.find(item => isDateInHolidayRange(date, item));
    return holiday
      ? [{
        sports_course: schedule.sports_course,
        term: Number(schedule.term),
        date,
        holiday: holiday.holiday,
      }]
      : [];
  });
}

async function getCancelledScheduleKeysForRows(rows) {
  const details = await getCancelledScheduleDetailsForRows(rows);
  return new Set(details.map(item =>
    `${item.sports_course}||${item.term}||${item.date}`
  ));
}

function addCancelledHolidayWorksheet(workbook, rows, holidayDetails) {
  const holidaySheet = workbook.addWorksheet('Cancelled Holidays (Excluded)');
  holidaySheet.columns = [
    { header: 'Student Number', key: 'stu_num', width: 16 },
    { header: 'Student Name', key: 'student_name', width: 28 },
    { header: 'Sports Course', key: 'sports_course', width: 40 },
    { header: 'Term', key: 'term', width: 10 },
    { header: 'Scheduled Date', key: 'date', width: 16 },
    { header: 'Holiday', key: 'holiday', width: 28 },
    { header: 'Attendance Status', key: 'status', width: 32 },
  ];
  holidaySheet.getRow(1).font = { bold: true };
  holidaySheet.getRow(1).fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFFFE5B4' },
  };

  const studentCourses = new Map();
  rows.forEach(row => {
    const key = `${String(row.stu_num || '').trim()}||${row.sports_course}||${Number(row.term)}`;
    if (!studentCourses.has(key)) {
      studentCourses.set(key, {
        stu_num: String(row.stu_num || '').trim(),
        student_name: row.student_name,
        sports_course: row.sports_course,
        term: Number(row.term),
      });
    }
  });

  holidayDetails.forEach(holiday => {
    for (const studentCourse of studentCourses.values()) {
      if (
        studentCourse.sports_course !== holiday.sports_course ||
        studentCourse.term !== holiday.term
      ) continue;
      holidaySheet.addRow({
        ...studentCourse,
        date: holiday.date,
        holiday: holiday.holiday,
        status: '☀️ Holiday — excluded from attendance',
      });
    }
  });
}

// Helper: Group attendances for calendar (by registration record)
function groupForCalendar(attendances, registrations, schedules = []) {
  const currentDateStr = getCurrentISTDate();
  const currentDate = new Date(currentDateStr);

  // 1. Initialize groups based on registrations
  const groups = registrations.map(reg => {
    const parsed = parseSportsCourse(reg.sports_course);
    let parsedDate = [];
    if (reg.add_drop_date && reg.add_drop_date.trim()) {
      parsedDate = reg.add_drop_date.split(' - ');
    }
    const dateStr = parsedDate[0];
    const status = parsedDate[1];

    let title = parsed.sport_name ? `${parsed.sport_name} (${parsed.course_code || ''})` : reg.sports_course;
    let startDate = null;
    let endDate = null;
    let label = '';

    if (status === 'DROPPED') {
      label = ' (Dropped)';
      endDate = parseAddDropDate(dateStr);
    } else if (status === 'ENROLLED') {
      label = ' (Enrolled)';
      startDate = parseAddDropDate(dateStr);
    }

    title += label;

    return {
      id: reg.id || `${reg.sports_course}_${Math.random()}`,
      sports_course: reg.sports_course,
      term: reg.term,
      coach_name: reg.coach_name,
      title: title,
      color: `hsl(${Math.random() * 360}, 70%, 50%)`,
      dates: {},
      startDate,
      endDate,
      status, // 'DROPPED', 'ENROLLED', or undefined
      eventDateStr: dateStr // This is in MM-DD-YYYY
    };
  });

  // 2. Add Scheduled Sessions from SportsCourseSetup
  groups.forEach(group => {
    const courseSchedules = schedules.filter(s =>
      s.sports_course === group.sports_course && Number(s.term) === Number(group.term)
    );
    courseSchedules.forEach(sched => {
      const schedDate = new Date(sched.date);
      const dateKey = sched.date.split('-').reverse().join('-'); // Convert YYYY-MM-DD to DD-MM-YYYY

      // Check if within this registration's window
      let valid = true;
      if (group.endDate && schedDate > group.endDate) valid = false;
      if (group.startDate && schedDate < group.startDate) valid = false;

      if (valid) {
        const weekday = schedDate.toLocaleDateString('en-US', { weekday: 'short' });
        let color = '#D5D8DC'; // Default: Scheduled

        group.dates[dateKey] = {
          date: dateKey,
          weekday: weekday,
          attendance: 'F', // Future/Scheduled
          punchtime: null,
          color: color,
        };
      }
    });
  });

  // 3. Distribute Attendances to Groups (Strictly within windows)
  attendances.forEach(att => {
    const attDate = parseDate(att.punchdate);
    const candidates = groups.filter(g =>
      g.sports_course === att.sports_course && Number(g.term) === Number(att.term)
    );

    for (const group of candidates) {
      let valid = true;
      if (group.endDate && attDate > group.endDate) valid = false;
      if (group.startDate && attDate < group.startDate) valid = false;

      if (valid) {
        let attendanceStatus = att.attendance;
        let color;
        if (attDate > currentDate) {
          attendanceStatus = 'F';
          color = '#D5D8DC';
        } else {
          color = attendanceStatus === 'P' ? '#2ECC71' : '#95A5A6';
        }

        group.dates[att.punchdate] = {
          date: att.punchdate,
          weekday: att.weekday,
          attendance: attendanceStatus,
          punchtime: att.punchtime,
          color: color,
          term: att.term || group.term,
          coach_name: att.coach_name || group.coach_name,
        };
        break;
      }
    }
  });

  // 4. Add Event Badges (Enrolled/Dropped) - Using MM-DD-YYYY to DD-MM-YYYY
  groups.forEach(group => {
    if (group.eventDateStr && group.status) {
      // Logic update: add_drop_date is now consistently DD-MM-YYYY from importer
      const [d, m, y] = group.eventDateStr.split('-').map(Number);
      const dateKey = `${String(d).padStart(2, '0')}-${String(m).padStart(2, '0')}-${y}`;
      const evtDate = new Date(y, m - 1, d);

      if (evtDate <= currentDate) {
        const weekday = evtDate.toLocaleDateString('en-US', { weekday: 'short' });
        const eventColor = group.status === 'DROPPED' ? '#e53e3e' : '#38a169';

        if (!group.dates[dateKey]) {
          group.dates[dateKey] = {
            date: dateKey,
            weekday,
            attendance: group.status,
            punchtime: null,
            color: eventColor
          };
        } else {
          group.dates[dateKey].attendance = group.status;
          group.dates[dateKey].color = eventColor;
        }
      }
    }
  });

  // Sort groups: Dropped sports first, then Enrolled sports (Chronological/Lifecycle)
  groups.sort((a, b) => {
    // Primary: Status (DROPPED comes before ENROLLED)
    if (a.status === 'DROPPED' && b.status !== 'DROPPED') return -1;
    if (a.status !== 'DROPPED' && b.status === 'DROPPED') return 1;

    // Secondary: Date (Earlier dates first)
    // We can use eventDateStr which is MM-DD-YYYY or the objects
    const dateA = a.startDate || a.endDate || new Date(0);
    const dateB = b.startDate || b.endDate || new Date(0);
    return dateA - dateB;
  });

  return groups;
}

// Main: Get paginated unique students with summaries, filtered
async function getFilteredStudents(filters = {}) {
  const {
    page = 1,
    limit = 50,
    search = '', // stu_num, student_name, course_code or sport_name
    academic_year = '',
    section = '',
    course_codes = '',
    sections = '',
    academic_years = '',
    sport_names = '',
    terms = '',
    sports_courses = '',
    coach_name = '',
    sport_name = '',
    sortField = '',
    sortDir = '',
  } = filters;

  const offset = (page - 1) * limit;

  // Build where clause as string
  let whereClause = '';
  let conditions = [];

  if (search) {
    conditions.push(`(sa.stu_num ILIKE '%${search}%' OR sa.student_name ILIKE '%${search}%' OR REGEXP_REPLACE(sa.sports_course, E'^(.*?)\\\\-(.*?)\\\\-(.*?)\\\\-(.*)$', '\\\\1', 'g') ILIKE '%${search}%' OR REGEXP_REPLACE(sa.sports_course, E'^(.*?)\\\\-(.*?)\\\\-(.*?)\\\\-(.*)$', '\\\\4', 'g') ILIKE '%${search}%')`);
  }

  if (coach_name) {
    conditions.push(`sa.coach_name = '${coach_name}'`);
  }

  if (sport_name) {
    conditions.push(`REGEXP_REPLACE(sa.sports_course, E'^(.*?)\\\\-(.*?)\\\\-(.*?)\\\\-(.*)$', '\\\\4', 'g') = '${sport_name}'`);
  }

  if (course_codes) {
    const codes = course_codes.split(',').map(c => `'${c.trim()}'`).join(',');
    conditions.push(`REGEXP_REPLACE(sa.sports_course, E'^(.*?)\\\\-(.*?)\\\\-(.*?)\\\\-(.*)$', '\\\\1', 'g') IN (${codes})`);
  }

  if (sections) {
    const secs = sections.split(',').map(s => `'${s.trim()}'`).join(',');
    conditions.push(`REGEXP_REPLACE(sa.sports_course, E'^(.*?)\\\\-(.*?)\\\\-(.*?)\\\\-(.*)$', '\\\\2', 'g') IN (${secs})`);
  }

  if (academic_years) {
    const years = academic_years.split(',').map(y => `'${y.trim()}'`).join(',');
    conditions.push(`REGEXP_REPLACE(sa.sports_course, E'^(.*?)\\\\-(.*?)\\\\-(.*?)\\\\-(.*)$', '\\\\3', 'g') IN (${years})`);
  }

  if (sport_names) {
    const sports = sport_names.split(',').map(sn => `'${sn.trim()}'`).join(',');
    conditions.push(`REGEXP_REPLACE(sa.sports_course, E'^(.*?)\\\\-(.*?)\\\\-(.*?)\\\\-(.*)$', '\\\\4', 'g') IN (${sports})`);
  }

  if (terms) {
    const ts = terms.split(',').map(t => `'${t.trim()}'`).join(',');
    conditions.push(`term IN (${ts})`);
  }

  if (sports_courses) {
    const courses = sports_courses.split(',').map(c => `'${c.trim()}'`).join(',');
    conditions.push(`sa.sports_course IN (${courses})`);
  }

  if (academic_year) {
    conditions.push(`REGEXP_REPLACE(sa.sports_course, E'^(.*?)\\\\-(.*?)\\\\-(.*?)\\\\-(.*)$', '\\\\3', 'g') = '${academic_year}'`);
  }

  if (section) {
    conditions.push(`REGEXP_REPLACE(sa.sports_course, E'^(.*?)\\\\-(.*?)\\\\-(.*?)\\\\-(.*)$', '\\\\2', 'g') = '${section}'`);
  }

  if (conditions.length > 0) {
    whereClause = `WHERE ${conditions.join(' AND ')}`;
  }
  const loadedAttendanceConditions = conditions.length > 0
    ? `AND ${conditions.join(' AND ')}`
    : '';

  const effectiveSortField = sortField || 'stu_num';
  const effectiveSortDir = sortDir || 'ASC';
  let orderByField = effectiveSortField;
  if (effectiveSortField === 'sports_courses') {
    orderByField = 'MIN(sports_course)';
  }
  const orderBy = `${orderByField} ${effectiveSortDir}`;

  // Combine generated attendance with loaded-only course/term totals so both
  // dashboard summaries and the student calendar use the same source data.
  const courseTotalsCte = `
    WITH course_totals AS (
      SELECT
        stu_num,
        student_name,
        sports_course,
        MAX(coach_name) AS coach_name,
        term,
        COUNT(*) FILTER (WHERE attendance IN ('P', 'A')) AS total_sessions,
        COUNT(*) FILTER (WHERE attendance = 'P') AS present_sessions,
        COUNT(*) FILTER (WHERE attendance = 'A') AS absent_sessions
      FROM app.sports_attendance sa
      ${whereClause}
        ${whereClause ? 'AND' : 'WHERE'} NOT EXISTS (
          SELECT 1
          FROM app.sports_course_setup scheduled
          JOIN app.holiday_list holiday
            ON scheduled.date BETWEEN holiday.date AND COALESCE(holiday.end_date, holiday.date)
          WHERE scheduled.sports_course = sa.sports_course
            AND scheduled.term = sa.term
            AND scheduled.date = CASE
              WHEN sa.punchdate ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN sa.punchdate::date
              ELSE TO_DATE(sa.punchdate, 'DD-MM-YYYY')
            END
        )
      GROUP BY stu_num, student_name, sports_course, term

      UNION ALL

      SELECT
        sa.stu_num,
        sa.student_name,
        sa.sports_course,
        sa.coach_name,
        sa.term,
        GREATEST(
          0,
          COALESCE(NULLIF(sa.total_sessions, 0), sa.attended_count + sa.absent_count)
            - COALESCE(holiday_counts.cancelled_sessions, 0)
        ) AS total_sessions,
        LEAST(
          sa.attended_count,
          GREATEST(
            0,
            COALESCE(NULLIF(sa.total_sessions, 0), sa.attended_count + sa.absent_count)
              - COALESCE(holiday_counts.cancelled_sessions, 0)
          )
        ) AS present_sessions,
        GREATEST(
          0,
          COALESCE(NULLIF(sa.total_sessions, 0), sa.attended_count + sa.absent_count)
            - COALESCE(holiday_counts.cancelled_sessions, 0)
            - LEAST(
              sa.attended_count,
              GREATEST(
                0,
                COALESCE(NULLIF(sa.total_sessions, 0), sa.attended_count + sa.absent_count)
                  - COALESCE(holiday_counts.cancelled_sessions, 0)
              )
            )
        ) AS absent_sessions
      FROM app.sports_loaded_attendance sa
      LEFT JOIN LATERAL (
        SELECT COUNT(DISTINCT scheduled.date)::int AS cancelled_sessions
        FROM app.sports_course_setup scheduled
        JOIN app.holiday_list holiday
          ON scheduled.date BETWEEN holiday.date AND COALESCE(holiday.end_date, holiday.date)
        WHERE scheduled.sports_course = sa.sports_course
          AND scheduled.term = sa.term
          AND scheduled.date <= CURRENT_DATE
      ) holiday_counts ON TRUE
      WHERE sa.is_active = TRUE
        ${loadedAttendanceConditions}
        AND NOT EXISTS (
          SELECT 1
          FROM app.sports_attendance existing
          WHERE existing.stu_num = sa.stu_num
            AND existing.sports_course = sa.sports_course
            AND existing.term = sa.term
        )
    )
  `;

  const rawQuery = `
    ${courseTotalsCte}
    SELECT 
      stu_num,
      student_name,
      JSON_AGG(
        JSON_BUILD_OBJECT(
          'sports_course', sports_course,
          'coach_name', coach_name,
          'term', term,
          'total_sessions', total_sessions,
          'present_sessions', present_sessions,
          'absent_sessions', absent_sessions,
          'boost_percentage', 0,
          'exemption_percentage', 0,
          'grade', CASE
            WHEN total_sessions > 0 AND (present_sessions::float / total_sessions::float) >= 0.75 THEN 'S'
            ELSE 'U'
          END
        )
      ) AS course_summaries
    FROM course_totals
    GROUP BY stu_num, student_name
    ORDER BY ${orderBy}
    LIMIT ${limit} OFFSET ${offset}
  `;

  const students = await SportsAttendance.sequelize.query(rawQuery, { type: Sequelize.QueryTypes.SELECT });

  // Count total
  const countQuery = `
    ${courseTotalsCte}
    SELECT COUNT(DISTINCT stu_num) as total
    FROM course_totals
  `;
  const [{ total }] = await SportsAttendance.sequelize.query(countQuery, { type: Sequelize.QueryTypes.SELECT });

  // Fetch active grade overrides, special exemptions, and boosts for this page's students
  const pageStuNums = students.map(s => (s.stu_num || '').trim()).filter(Boolean);
  let gradeOverrideMap = {};
  let exemptionMap = {};
  let boostMap = {};

  if (pageStuNums.length > 0) {
    try {
      const activeGradeOverrides = await SportsGradeOverride.findAll({
        where: { stu_num: { [Op.in]: pageStuNums }, is_active: true },
        raw: true,
      });
      activeGradeOverrides.forEach(go => {
        gradeOverrideMap[`${(go.stu_num || '').trim()}_${(go.sports_course || '').trim()}_${go.term}`] = go.new_grade;
      });

      const activeSpecialExemptions = await SportsSpecialExemption.findAll({
        where: { stu_num: { [Op.in]: pageStuNums }, is_active: true },
        raw: true,
      });
      activeSpecialExemptions.forEach(se => {
        exemptionMap[`${(se.stu_num || '').trim()}_${(se.sports_course || '').trim()}_${se.term}`] = se;
      });

      const activeBoosts = await SportsMasterClassAttendanceBoost.findAll({
        where: { stu_num: { [Op.in]: pageStuNums }, attended: true },
        raw: true,
      });
      activeBoosts.forEach(b => {
        const key = `${(b.stu_num || '').trim()}_${(b.boosted_sport_course || '').trim()}_${b.term}`;
        boostMap[key] = (boostMap[key] || 0) + parseFloat(b.boost_percentage || 10);
      });
    } catch (enrichErr) {
      console.warn('[GetFilteredStudents] Warning enriching grades:', enrichErr.message);
    }
  }

  return {
    data: students.map(s => {
      let parsedSummaries = [];
      if (s.course_summaries) {
        try {
          if (typeof s.course_summaries === 'string') {
            parsedSummaries = JSON.parse(s.course_summaries);
          } else {
            parsedSummaries = s.course_summaries;
          }
        } catch (e) {
          console.error('Parse error:', e, s.course_summaries);
          parsedSummaries = [];
        }
      }

      const stuNumTrim = (s.stu_num || '').trim();
      const enrichedSummaries = parsedSummaries.map(course => {
        const courseTrim = (course.sports_course || '').trim();
        const key = `${stuNumTrim}_${courseTrim}_${course.term}`;

        const total = parseInt(course.total_sessions || 0, 10);
        const present = parseInt(course.present_sessions || 0, 10);
        const basePct = total > 0 ? (present / total) * 100 : 0;
        const mcBoost = boostMap[key] || 0;
        const specialEx = exemptionMap[key];
        const exPct = specialEx ? parseFloat(specialEx.exemption_percentage || 0) : 0;
        const finalPct = Math.min(100, Math.round(basePct + mcBoost + exPct));
        const naturalGrade = finalPct >= 75 ? 'S' : 'U';

        // Derive from all course-term sessions, then apply active grade adjustments.
        const effectiveGrade = gradeOverrideMap[key] 
          || (specialEx ? specialEx.new_grade : null)
          || naturalGrade;

        return {
          ...course,
          grade: effectiveGrade || 'U',
          attendance_percentage: finalPct,
          boost_percentage: mcBoost,
          exemption_percentage: exPct,
          is_grade_override: Boolean(gradeOverrideMap[key]),
        };
      });

      return {
        ...s,
        course_summaries: enrichedSummaries,
      };
    }).filter(s => s.course_summaries && s.course_summaries.length > 0),
    total: parseInt(total || 0),
    page: parseInt(page),
    pages: Math.ceil(parseInt(total || 0) / limit),
  };
}

// Get unique values for a column
async function getUniqueValues(column, filters = {}) {
  let actualColumn = column;
  const { search = '', sport_name = '', coach_name = '' } = filters;

  if (column === 'sports_courses') {
    actualColumn = 'sports_course';
  }

  if (column === 'sport_name') {
    // Special handling for sport_name which is a part of sports_course
    // REGEXP_REPLACE(sa.sports_course, E'^(.*?)\\-(.*?)\\-(.*?)\\-(.*)$', '\\4', 'g')
    const query = `
      SELECT DISTINCT REGEXP_REPLACE(sports_course, E'^(.*?)\\\\-(.*?)\\\\-(.*?)\\\\-(.*)$', '\\\\4', 'g') as sport_name
      FROM app.sports_attendance
      WHERE sports_course IS NOT NULL
      ORDER BY sport_name ASC
    `;
    const results = await SportsAttendance.sequelize.query(query, { type: Sequelize.QueryTypes.SELECT });
    return results.map(r => r.sport_name).filter(Boolean);
  }

  const allowedColumns = ['sports_course', 'term', 'coach_name'];
  if (!allowedColumns.includes(actualColumn)) {
    throw new Error('Invalid column');
  }

  const where = { [actualColumn]: { [Op.not]: null } };

  if (search) {
    where[actualColumn][Op.iLike] = `%${search}%`;
  }

  // Dependent filters
  if (sport_name && actualColumn === 'coach_name') {
    // If filtering coaches by sport
    const query = `
      SELECT DISTINCT coach_name
      FROM app.sports_attendance
      WHERE coach_name IS NOT NULL 
      AND REGEXP_REPLACE(sports_course, E'^(.*?)\\\\-(.*?)\\\\-(.*?)\\\\-(.*)$', '\\\\4', 'g') = '${sport_name}'
      ORDER BY coach_name ASC
    `;
    const results = await SportsAttendance.sequelize.query(query, { type: Sequelize.QueryTypes.SELECT });
    return results.map(r => r.coach_name).filter(Boolean);
  }

  if (coach_name && actualColumn === 'sports_course') {
    // If filtering courses by coach
    const query = `
      SELECT DISTINCT sports_course
      FROM app.sports_attendance
      WHERE sports_course IS NOT NULL 
      AND coach_name = '${coach_name}'
      ORDER BY sports_course ASC
    `;
    const results = await SportsAttendance.sequelize.query(query, { type: Sequelize.QueryTypes.SELECT });
    return results.map(r => r.sports_course).filter(Boolean);
  }

  const values = await SportsAttendance.findAll({
    attributes: [[fn('DISTINCT', col(actualColumn)), actualColumn]],
    where,
    order: [[actualColumn, 'ASC']],
    raw: true,
  });

  const unique = values.map(v => v[actualColumn]).filter(val => val !== '');

  if (actualColumn === 'term') {
    const loadedTerms = await SportsLoadedAttendance.findAll({
      attributes: [[fn('DISTINCT', col('term')), 'term']],
      where: { is_active: true },
      order: [['term', 'ASC']],
      raw: true,
    });
    return [...new Set([...unique, ...loadedTerms.map(row => row.term).filter(Boolean)])]
      .sort((a, b) => Number(a) - Number(b));
  }

  return unique;
}

async function getStudentCalendar(stuNum) {
  const attendances = await SportsAttendance.findAll({
    where: { stu_num: stuNum },
    raw: true,
  });

  // Fetch all registrations for this student
  const registrations = await SportsRegisteredStudents.findAll({
    where: { stu_num: stuNum },
    raw: true,
  });

  const loadedAttendance = await SportsLoadedAttendance.findAll({
    where: { stu_num: stuNum, is_active: true },
    raw: true,
  });

  loadedAttendance.forEach(loaded => {
    const hasRegistration = registrations.some(reg =>
      reg.sports_course === loaded.sports_course &&
      Number(reg.term) === Number(loaded.term)
    );
    if (!hasRegistration) {
      registrations.push({
        id: `loaded-${loaded.id}`,
        stu_num: loaded.stu_num,
        student_name: loaded.student_name,
        sports_course: loaded.sports_course,
        coach_name: loaded.coach_name,
        term: loaded.term,
        add_drop_date: null,
      });
    }
  });

  attendances.forEach(attendance => {
    const hasRegistration = registrations.some(reg =>
      reg.sports_course === attendance.sports_course &&
      Number(reg.term) === Number(attendance.term)
    );
    if (!hasRegistration) {
      registrations.push({
        id: `attendance-${attendance.sports_course}-${attendance.term}`,
        stu_num: attendance.stu_num,
        student_name: attendance.student_name,
        sports_course: attendance.sports_course,
        coach_name: attendance.coach_name,
        term: attendance.term,
        add_drop_date: null,
      });
    }
  });

  if (attendances.length === 0 && registrations.length === 0) {
    return { calendar: [], summary: {} };
  }

  // Determine unique courses to fetch schedules
  const uniqueCourses = new Set();
  attendances.forEach(att => uniqueCourses.add(att.sports_course));
  registrations.forEach(reg => uniqueCourses.add(reg.sports_course));
  const courseStrings = Array.from(uniqueCourses);

  // Fetch student name from either registration or attendance
  const student_name = registrations.find(reg => reg.student_name)?.student_name
    || attendances[0]?.student_name
    || loadedAttendance[0]?.student_name
    || 'Unknown';

  // Fetch all schedules for these sports
  const schedules = await SportsCourseSetup.findAll({
    where: { sports_course: { [Op.in]: courseStrings } },
    raw: true,
  });
  const holidays = await HolidayList.findAll({ raw: true });
  const cancelledScheduleKeys = getHolidayScheduleKeys(schedules, holidays);

  // Fetch active class cancellations (ALL students or INDIVIDUAL for this student)
  let activeClassCancellations = [];
  try {
    activeClassCancellations = await SportsClassCancellation.findAll({
      where: {
        is_active: true,
        [Op.or]: [
          { cancellation_scope: 'ALL', sports_course: { [Op.in]: courseStrings } },
          { cancellation_scope: 'INDIVIDUAL', stu_num: stuNum },
        ],
      },
      raw: true,
    });
  } catch (cancelErr) {
    console.error('Error fetching class cancellations for calendar:', cancelErr.message);
  }

  const isCancelledClassDate = (course, term, punchdate) => {
    return activeClassCancellations.some(c =>
      (c.sports_course || '').trim() === (course || '').trim() &&
      Number(c.term) === Number(term) &&
      c.punchdate === punchdate &&
      (c.cancellation_scope === 'ALL' || (c.cancellation_scope === 'INDIVIDUAL' && (c.stu_num || '').trim() === String(stuNum).trim()))
    );
  };

  const activeAttendances = attendances.filter(
    row => !isCancelledScheduledAttendance(row, cancelledScheduleKeys) && !isCancelledClassDate(row.sports_course, row.term, row.punchdate)
  );

  // Fetch active overrides for this student to mark in calendar
  const activeOverrides = await SportsAttendanceOverride.findAll({
    where: { stu_num: stuNum, is_active: true },
    raw: true,
  });
  const overrideMap = new Map();
  activeOverrides.forEach(o => {
    overrideMap.set(`${o.sports_course}||${o.term}||${o.punchdate}`, o);
  });

  // Map sports to enrollment and drop dates
  const calendarGroups = groupForCalendar(activeAttendances, registrations, schedules);

  schedules.forEach(schedule => {
    const dateISO = toISODate(schedule.date);
    if (!dateISO || !cancelledScheduleKeys.has(
      `${schedule.sports_course}||${Number(schedule.term)}||${dateISO}`
    )) return;
    const holiday = holidays.find(item => isDateInHolidayRange(dateISO, item));
    const group = calendarGroups.find(item =>
      item.sports_course === schedule.sports_course &&
      Number(item.term) === Number(schedule.term)
    );
    if (!group) return;
    const [year, month, day] = dateISO.split('-');
    const dateKey = `${day}-${month}-${year}`;
    const date = new Date(`${dateISO}T00:00:00Z`);
    group.dates[dateKey] = {
      date: dateKey,
      weekday: date.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }),
      attendance: 'HOLIDAY',
      holiday_name: holiday?.holiday || 'Holiday',
    };
  });

  // Annotate calendar dates with class cancellations
  activeClassCancellations.forEach(cancel => {
    const group = calendarGroups.find(item =>
      (item.sports_course || '').trim() === (cancel.sports_course || '').trim() &&
      Number(item.term) === Number(cancel.term)
    );
    if (!group) return;
    const dateKey = cancel.punchdate;
    const dateObj = new Date(`${cancel.cancellation_date}T00:00:00Z`);
    const weekday = !isNaN(dateObj.getTime()) ? dateObj.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }) : '';
    group.dates[dateKey] = {
      date: dateKey,
      weekday: group.dates[dateKey]?.weekday || weekday,
      attendance: 'CANCELLED',
      color: '#E67E22',
      is_cancelled: true,
      cancellation_id: cancel.id,
      cancellation_scope: cancel.cancellation_scope,
      cancellation_reason: cancel.reason_category,
      cancellation_details: cancel.reason_details,
      cancelled_by: cancel.cancelled_by_username,
    };
  });

  // Annotate calendar dates with override metadata
  calendarGroups.forEach(group => {
    Object.keys(group.dates).forEach(dateKey => {
      const dateData = group.dates[dateKey];
      // Check each possible term for this student+course+date
      for (const [key, override] of overrideMap) {
        if (Number(override.term) === Number(group.term) &&
            key === `${group.sports_course}||${override.term}||${dateKey}`) {
          dateData.is_override = true;
          dateData.override_by = override.overridden_by_username;
          dateData.override_at = override.created_at;
          dateData.override_reason = OVERRIDE_REASONS[override.override_reason] || override.override_reason;
          break;
        }
      }
    });
  });

  // ─── MasterClass Boost Integration ───────────────────────────────────────────
  // Query all attended boosts for this student
  let masterclassBoosts = [];
  try {
    masterclassBoosts = await SportsMasterClassAttendanceBoost.findAll({
      where: { stu_num: stuNum },
      include: [{
        model: SportsMasterClassRegistration,
        as: 'registration',
        attributes: ['event_uid', 'boosted_sport_course'],
        include: [{
          model: SportsMasterClassEvent,
          as: 'event',
          attributes: ['event_name', 'event_date', 'start_time', 'end_time'],
        }],
      }],
      raw: false,
    });
  } catch (boostErr) {
    console.error('Error fetching MasterClass boosts (non-fatal):', boostErr.message);
  }

  // Inject MasterClass event dates into calendar groups as dark-green badges
  masterclassBoosts.forEach(boost => {
    if (!boost.attended || !boost.registration?.event?.event_date) return;
    const eventDate = new Date(boost.registration.event.event_date);
    const dd = String(eventDate.getDate()).padStart(2, '0');
    const mm = String(eventDate.getMonth() + 1).padStart(2, '0');
    const yyyy = eventDate.getFullYear();
    const dateKey = `${dd}-${mm}-${yyyy}`;
    const weekday = eventDate.toLocaleDateString('en-US', { weekday: 'short' });
    const boostedCourse = boost.registration.boosted_sport_course;

    // Find the calendar group matching the boosted course
    const targetGroup = calendarGroups.find(g =>
      g.sports_course === boostedCourse && Number(g.term) === Number(boost.term)
    );
    if (targetGroup) {
      // Only inject if no existing attendance entry or override it with MC badge
      if (!targetGroup.dates[dateKey] || targetGroup.dates[dateKey].attendance === 'F') {
        targetGroup.dates[dateKey] = {
          date: dateKey,
          weekday,
          attendance: 'MC',
          punchtime: boost.matched_punch_time || null,
          color: '#145A32',
          is_masterclass: true,
          mc_event_name: boost.registration.event.event_name,
          mc_boost_pct: boost.boost_percentage,
        };
      } else {
        // Mark existing entry as also having MC
        targetGroup.dates[dateKey].is_masterclass = true;
        targetGroup.dates[dateKey].mc_event_name = boost.registration.event.event_name;
        targetGroup.dates[dateKey].mc_boost_pct = boost.boost_percentage;
      }
    }
  });

  // Build per-course boost totals for percentage breakdown
  const boostByCourse = {};
  masterclassBoosts.forEach(boost => {
    if (!boost.attended || !boost.registration) return;
    const courseTermKey = `${boost.registration.boosted_sport_course}||${boost.term}`;
    if (!boostByCourse[courseTermKey]) boostByCourse[courseTermKey] = { total_boost: 0, event_count: 0 };
    boostByCourse[courseTermKey].total_boost += parseFloat(boost.boost_percentage || 10);
    boostByCourse[courseTermKey].event_count += 1;
  });

  // Derive summary counts from course/term attendance totals, matching the
  // dashboard and including loaded attendance when generated rows are absent.
  let totalPresent = 0;
  let totalSessions = 0;

  calendarGroups.forEach(group => {
    const groupAttendances = activeAttendances.filter(a =>
      a.sports_course === group.sports_course && Number(a.term) === Number(group.term) &&
      (a.attendance === 'P' || a.attendance === 'A')
    );
    const loaded = loadedAttendance.find(row =>
      row.sports_course === group.sports_course && Number(row.term) === Number(group.term)
    );
    const holidayScheduleCount = schedules.filter(schedule =>
      schedule.sports_course === group.sports_course &&
      Number(schedule.term) === Number(group.term) &&
      toISODate(schedule.date) <= getCurrentISTDate() &&
      cancelledScheduleKeys.has(
        `${schedule.sports_course}||${Number(schedule.term)}||${toISODate(schedule.date)}`
      )
    ).length;
    const loadedTotal = loaded
      ? Number(loaded.total_sessions || (Number(loaded.attended_count) + Number(loaded.absent_count)))
      : 0;
    group.total_sessions = groupAttendances.length ||
      Math.max(0, loadedTotal - holidayScheduleCount);
    group.present_sessions = groupAttendances.length
      ? groupAttendances.filter(a => a.attendance === 'P').length
      : Math.min(group.total_sessions, loaded ? Number(loaded.attended_count || 0) : 0);
    group.absent_sessions = Math.max(0, group.total_sessions - group.present_sessions);
    totalSessions += group.total_sessions;
    totalPresent += group.present_sessions;
  });

  const basePercentage = totalSessions > 0 ? (totalPresent / totalSessions) * 100 : 0;

  const totalBoostPct = Object.values(boostByCourse).reduce((sum, b) => sum + b.total_boost, 0);
  const totalBoostEvents = Object.values(boostByCourse).reduce((sum, b) => sum + b.event_count, 0);

  // Fetch active grade overrides for this student
  let activeGradeOverrides = [];
  try {
    activeGradeOverrides = await SportsGradeOverride.findAll({
      where: { stu_num: stuNum, is_active: true },
      raw: true,
    });
  } catch (goErr) {
    console.error('Error fetching grade overrides (non-fatal):', goErr.message);
  }
  const gradeOverrideMap = activeGradeOverrides.reduce((acc, go) => {
    acc[`${go.sports_course}||${go.term}`] = go;
    return acc;
  }, {});

  // Fetch active special exemptions for this student (Sports Director / SportsSuperAdmin)
  let activeSpecialExemptions = [];
  try {
    activeSpecialExemptions = await SportsSpecialExemption.findAll({
      where: { stu_num: stuNum, is_active: true },
      raw: true,
    });
  } catch (exErr) {
    console.error('Error fetching special exemptions (non-fatal):', exErr.message);
  }
  const specialExemptionMap = activeSpecialExemptions.reduce((acc, ex) => {
    acc[`${ex.sports_course}||${ex.term}`] = ex;
    return acc;
  }, {});

  const totalExemptionPct = Object.values(specialExemptionMap).reduce((sum, ex) => sum + parseFloat(ex.exemption_percentage || 0), 0);
  const finalPercentage = Math.min(100, Math.round(basePercentage + totalBoostPct + totalExemptionPct));
  const roundedBasePercentage = Math.round(basePercentage);

  let breakdownParts = [`${roundedBasePercentage}% attendance`];
  if (totalBoostPct > 0) {
    breakdownParts.push(`${totalBoostPct}% MasterClass`);
  }
  if (totalExemptionPct > 0) {
    breakdownParts.push(`${totalExemptionPct}% Sports Director Exemption`);
  }
  let breakdownText = breakdownParts.length > 1 ? `${finalPercentage}% (${breakdownParts.join(' + ')})` : `${finalPercentage}%`;

  // Assign grade to each calendar group (course)
  calendarGroups.forEach(group => {
    const key = `${group.sports_course}||${group.term}`;
    const activeGo = gradeOverrideMap[key];
    const activeEx = specialExemptionMap[key];
    const groupTotal = group.total_sessions;
    const groupPresent = group.present_sessions;
    const groupBasePercentage = groupTotal > 0 ? (groupPresent / groupTotal) * 100 : 0;
    const groupBoost = boostByCourse[key]?.total_boost || 0;
    const exPct = activeEx ? parseFloat(activeEx.exemption_percentage || 0) : 0;
    const groupFinalPercentage = Math.min(100, Math.round(groupBasePercentage + groupBoost + exPct));
    group.boost_percentage = groupBoost;
    group.exemption_percentage = exPct;
    group.attendance_percentage = groupFinalPercentage;
    group.special_exemption = activeEx || null;
    if (activeEx) {
      group.is_special_exemption = true;
      group.special_exemption_percentage = exPct;
      group.special_exemption_comment = activeEx.comment;
      group.special_exemption_by = activeEx.exempted_by_username;
    }
    const naturalGrade = groupFinalPercentage >= 75 ? 'S' : 'U';
    group.grade = activeGo ? activeGo.new_grade : (activeEx ? activeEx.new_grade : naturalGrade);
    group.is_grade_override = Boolean(activeGo);
    if (activeGo) {
      group.grade_override_reason = activeGo.override_reason;
      group.grade_custom_reason = activeGo.custom_reason;
      group.grade_overridden_by = activeGo.overridden_by_username;
    }
  });

  const overallGrade = finalPercentage >= 75 ? 'S' : 'U';
  const hasAnySpecialExemption = activeSpecialExemptions.length > 0;

  const summary = {
    total: totalSessions,
    present: totalPresent,
    absent: totalSessions - totalPresent,
    percentage: finalPercentage,
    base_percentage: basePercentage,
    boost_percentage: totalBoostPct,
    boost_events: totalBoostEvents,
    exemption_percentage: totalExemptionPct,
    is_special_exemption: hasAnySpecialExemption,
    breakdown: breakdownText,
    boost_by_course: boostByCourse,
    grade: overallGrade,
    is_grade_override: false,
  };

  return {
    stu_num: stuNum,
    student_name: student_name,
    calendar: calendarGroups,
    summary: summary,
    grade_overrides: activeGradeOverrides,
    special_exemptions: activeSpecialExemptions,
    class_cancellations: activeClassCancellations,
    masterclass_boosts: masterclassBoosts.filter(b => b.attended).map(b => ({
      event_name: b.registration?.event?.event_name,
      event_date: b.registration?.event?.event_date,
      boosted_sport_course: b.registration?.boosted_sport_course,
      boost_percentage: b.boost_percentage,
      matched_punch_time: b.matched_punch_time,
    })),
  };
}

const sportsAttendanceController = {
  async getAll(req, res) {
    try {
      const filters = req.query; // All query params as filters
      const data = await getFilteredStudents(filters);

      // Cache result if no specific filters (for default dashboard)
      if (Object.keys(filters).length === 0 || (filters.page && parseInt(filters.page) === 1)) {
        await redisClient.setEx('sportsAttendanceAll', 300, JSON.stringify(data)); // 5 min cache
      }

      res.json(data);
    } catch (error) {
      console.error('Error in getAll:', error);
      res.status(500).json({ message: 'Error fetching sports attendance data', error: error.message });
    }
  },

  async getUnique(req, res) {
    try {
      const { column } = req.query;
      const uniqueValues = await getUniqueValues(column, req.query);
      res.json(uniqueValues);
    } catch (error) {
      console.error('Error fetching unique values:', error);
      res.status(500).json({ message: 'Error fetching unique values', error: error.message });
    }
  },

  async getStudentDetails(req, res) {
    try {
      const { stu_num } = req.params;
      // const cached = await redisClient.get(`sportsAttendanceStudent:${stu_num}`);
      // if (cached) {
      //   return res.json(JSON.parse(cached));
      // }

      const details = await getStudentCalendar(stu_num);
      await redisClient.setEx(`sportsAttendanceStudent:${stu_num}`, 300, JSON.stringify(details)); // 5 min
      res.json(details);
    } catch (error) {
      console.error('Error in getStudentDetails:', error);
      res.status(500).json({ message: 'Error fetching student details', error: error.message });
    }
  },

  async exportSportsAttendance(req, res) {
    try {
      const ExcelJS = require('exceljs');
      const filters = req.query;

      // 1. Build Where Clause
      let whereClause = '';
      let conditions = [];
      const {
        search, academic_year, section, course_codes, sections,
        academic_years, sport_names, terms, sports_courses,
        coach_name, sport_name
      } = filters;

      if (search) {
        conditions.push(`(sa.stu_num ILIKE '%${search}%' OR sa.student_name ILIKE '%${search}%' OR REGEXP_REPLACE(sa.sports_course, E'^(.*?)\\\\-(.*?)\\\\-(.*?)\\\\-(.*)$', '\\\\1', 'g') ILIKE '%${search}%' OR REGEXP_REPLACE(sa.sports_course, E'^(.*?)\\\\-(.*?)\\\\-(.*?)\\\\-(.*)$', '\\\\4', 'g') ILIKE '%${search}%')`);
      }
      if (coach_name) conditions.push(`sa.coach_name = '${coach_name}'`);
      if (sport_name) conditions.push(`REGEXP_REPLACE(sa.sports_course, E'^(.*?)\\\\-(.*?)\\\\-(.*?)\\\\-(.*)$', '\\\\4', 'g') = '${sport_name}'`);
      if (course_codes) {
        const codes = course_codes.split(',').map(c => `'${c.trim()}'`).join(',');
        conditions.push(`REGEXP_REPLACE(sa.sports_course, E'^(.*?)\\\\-(.*?)\\\\-(.*?)\\\\-(.*)$', '\\\\1', 'g') IN (${codes})`);
      }
      if (sections) {
        const secs = sections.split(',').map(s => `'${s.trim()}'`).join(',');
        conditions.push(`REGEXP_REPLACE(sa.sports_course, E'^(.*?)\\\\-(.*?)\\\\-(.*?)\\\\-(.*)$', '\\\\2', 'g') IN (${secs})`);
      }
      if (academic_years) {
        const years = academic_years.split(',').map(y => `'${y.trim()}'`).join(',');
        conditions.push(`REGEXP_REPLACE(sa.sports_course, E'^(.*?)\\\\-(.*?)\\\\-(.*?)\\\\-(.*)$', '\\\\3', 'g') IN (${years})`);
      }
      if (sport_names) {
        const sports = sport_names.split(',').map(sn => `'${sn.trim()}'`).join(',');
        conditions.push(`REGEXP_REPLACE(sa.sports_course, E'^(.*?)\\\\-(.*?)\\\\-(.*?)\\\\-(.*)$', '\\\\4', 'g') IN (${sports})`);
      }
      if (terms) {
        const ts = terms.split(',').map(t => `'${t.trim()}'`).join(',');
        conditions.push(`term IN (${ts})`);
      }
      if (sports_courses) {
        const courses = sports_courses.split(',').map(c => `'${c.trim()}'`).join(',');
        conditions.push(`sa.sports_course IN (${courses})`);
      }
      if (academic_year) conditions.push(`REGEXP_REPLACE(sa.sports_course, E'^(.*?)\\\\-(.*?)\\\\-(.*?)\\\\-(.*)$', '\\\\3', 'g') = '${academic_year}'`);
      if (section) conditions.push(`REGEXP_REPLACE(sa.sports_course, E'^(.*?)\\\\-(.*?)\\\\-(.*?)\\\\-(.*)$', '\\\\2', 'g') = '${section}'`);

      if (conditions.length > 0) whereClause = `WHERE ${conditions.join(' AND ')}`;

      // 2. Query Raw Data
      const rawQuery = `
        SELECT sports_course, coach_name, student_name, stu_num, term, punchdate, punchtime, weekday, attendance, grade
        FROM app.sports_attendance sa
        ${whereClause}
        ORDER BY sports_course ASC, student_name ASC, punchdate DESC
      `;
      const rows = await SportsAttendance.sequelize.query(rawQuery, { type: Sequelize.QueryTypes.SELECT });
      const cancelledHolidayDetails = await getCancelledScheduleDetailsForRows(rows);
      const cancelledScheduleKeys = new Set(cancelledHolidayDetails.map(item =>
        `${item.sports_course}||${item.term}||${item.date}`
      ));

      // Filter out dropped students — but protect loaded (external/offline) attendance
      const droppedRecords = await SportsRegisteredStudents.findAll({
        where: {
          add_drop_date: { [Op.like]: '%DROPPED%' }
        },
        attributes: ['stu_num', 'sports_course', 'term'],
        raw: true
      });
      const droppedSet = new Set(droppedRecords.map(r => `${r.stu_num}_${r.sports_course}_${r.term}`));

      // Build a set of student+course+term records with active loaded attendance.
      // These must NEVER be filtered out by the drop filter — loaded attendance
      // represents external/offline courses that should always appear in exports.
      let loadedActiveSet = new Set();
      try {
        const loadedRecords = await SportsLoadedAttendance.findAll({
          where: { is_active: true },
          attributes: ['stu_num', 'sports_course', 'term'],
          raw: true,
        });
        loadedActiveSet = new Set(loadedRecords.map(r =>
          `${(r.stu_num || '').trim()}_${(r.sports_course || '').trim()}_${r.term}`
        ));
      } catch (loadedErr) {
        console.warn('[ExportRaw] Warning fetching loaded attendance for drop-filter protection:', loadedErr.message);
      }

      const filteredRows = rows.filter(row => {
        if (isCancelledScheduledAttendance(row, cancelledScheduleKeys)) return false;
        const key = `${row.stu_num}_${row.sports_course}_${row.term}`;
        const keyTrimmed = `${(row.stu_num || '').trim()}_${(row.sports_course || '').trim()}_${row.term}`;
        // Keep the row if it has active loaded attendance OR is not in the dropped set
        if (loadedActiveSet.has(keyTrimmed)) return true;
        return !droppedSet.has(key);
      });

      // 3. Create Excel (Raw Only)
      const workbook = new ExcelJS.Workbook();
      const worksheet = workbook.addWorksheet('Attendance Records');
      worksheet.columns = [
        { header: 'Sports Course', key: 'sports_course', width: 40 },
        { header: 'Coach Name', key: 'coach_name', width: 25 },
        { header: 'Student Name', key: 'student_name', width: 30 },
        { header: 'Student Number', key: 'stu_num', width: 15 },
        { header: 'Term', key: 'term', width: 15 },
        { header: 'Punch Date', key: 'punchdate', width: 15 },
        { header: 'Punch Time', key: 'punchtime', width: 15 },
        { header: 'Weekday', key: 'weekday', width: 15 },
        { header: 'Attendance', key: 'attendance', width: 10 },
        { header: 'Grade', key: 'grade', width: 10 },
      ];
      worksheet.getRow(1).font = { bold: true };
      worksheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE0E0E0' } };
      filteredRows.forEach(row => worksheet.addRow(row));
      addCancelledHolidayWorksheet(workbook, rows, cancelledHolidayDetails);

      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', 'attachment; filename=Sports_Attendance_Raw.xlsx');
      await workbook.xlsx.write(res);
      res.end();
    } catch (error) {
      console.error('Error exporting raw sports attendance:', error);
      res.status(500).json({ message: 'Error exporting raw data', error: error.message });
    }
  },

  async getRebuildStatus(req, res) {
    try {
      res.json({ rebuilding: isRebuilding() });
    } catch (error) {
      console.error('Error checking rebuild status:', error);
      res.status(500).json({ message: 'Error checking rebuild status', error: error.message });
    }
  },

  async exportConsolidatedSportsAttendance(req, res) {
    try {
      // If attendance is currently rebuilding, wait for it to finish
      // so the export always contains the latest complete data.
      let waited = false;
      if (isRebuilding()) {
        waited = true;
        console.log('[ExportConsolidated] Attendance rebuild in progress — waiting for completion before exporting...');
        await waitForRebuildComplete(120000, 500);
        console.log('[ExportConsolidated] Rebuild complete. Proceeding with export.');
      }

      const ExcelJS = require('exceljs');
      const filters = req.query;

      // 1. Build Where Clause (Same logic)
      let whereClause = '';
      let conditions = [];
      const {
        search, academic_year, section, course_codes, sections,
        academic_years, sport_names, terms, sports_courses,
        coach_name, sport_name
      } = filters;

      if (search) conditions.push(`(sa.stu_num ILIKE '%${search}%' OR sa.student_name ILIKE '%${search}%' OR REGEXP_REPLACE(sa.sports_course, E'^(.*?)\\\\-(.*?)\\\\-(.*?)\\\\-(.*)$', '\\\\1', 'g') ILIKE '%${search}%' OR REGEXP_REPLACE(sa.sports_course, E'^(.*?)\\\\-(.*?)\\\\-(.*?)\\\\-(.*)$', '\\\\4', 'g') ILIKE '%${search}%')`);
      if (coach_name) conditions.push(`sa.coach_name = '${coach_name}'`);
      if (sport_name) conditions.push(`REGEXP_REPLACE(sa.sports_course, E'^(.*?)\\\\-(.*?)\\\\-(.*?)\\\\-(.*)$', '\\\\4', 'g') = '${sport_name}'`);
      if (course_codes) {
        const codes = course_codes.split(',').map(c => `'${c.trim()}'`).join(',');
        conditions.push(`REGEXP_REPLACE(sa.sports_course, E'^(.*?)\\\\-(.*?)\\\\-(.*?)\\\\-(.*)$', '\\\\1', 'g') IN (${codes})`);
      }
      if (sections) {
        const secs = sections.split(',').map(s => `'${s.trim()}'`).join(',');
        conditions.push(`REGEXP_REPLACE(sa.sports_course, E'^(.*?)\\\\-(.*?)\\\\-(.*?)\\\\-(.*)$', '\\\\2', 'g') IN (${secs})`);
      }
      if (academic_years) {
        const years = academic_years.split(',').map(y => `'${y.trim()}'`).join(',');
        conditions.push(`REGEXP_REPLACE(sa.sports_course, E'^(.*?)\\\\-(.*?)\\\\-(.*?)\\\\-(.*)$', '\\\\3', 'g') IN (${years})`);
      }
      if (sport_names) {
        const sports = sport_names.split(',').map(sn => `'${sn.trim()}'`).join(',');
        conditions.push(`REGEXP_REPLACE(sa.sports_course, E'^(.*?)\\\\-(.*?)\\\\-(.*?)\\\\-(.*)$', '\\\\4', 'g') IN (${sports})`);
      }
      if (terms) {
        const ts = terms.split(',').map(t => `'${t.trim()}'`).join(',');
        conditions.push(`term IN (${ts})`);
      }
      if (sports_courses) {
        const courses = sports_courses.split(',').map(c => `'${c.trim()}'`).join(',');
        conditions.push(`sa.sports_course IN (${courses})`);
      }
      if (academic_year) conditions.push(`REGEXP_REPLACE(sa.sports_course, E'^(.*?)\\\\-(.*?)\\\\-(.*?)\\\\-(.*)$', '\\\\3', 'g') = '${academic_year}'`);
      if (section) conditions.push(`REGEXP_REPLACE(sa.sports_course, E'^(.*?)\\\\-(.*?)\\\\-(.*?)\\\\-(.*)$', '\\\\2', 'g') = '${section}'`);

      if (conditions.length > 0) whereClause = `WHERE ${conditions.join(' AND ')}`;

      // 2. Query Raw Data
      const rawQuery = `
        SELECT sports_course, coach_name, student_name, stu_num, term, attendance, grade
        FROM app.sports_attendance sa
        ${whereClause}
      `;
      const rows = await SportsAttendance.sequelize.query(rawQuery, { type: Sequelize.QueryTypes.SELECT });
      const cancelledHolidayDetails = await getCancelledScheduleDetailsForRows(rows);
      const cancelledScheduleKeys = new Set(cancelledHolidayDetails.map(item =>
        `${item.sports_course}||${item.term}||${item.date}`
      ));

      // Filter out dropped students — but protect loaded (external/offline) attendance
      const droppedRecords = await SportsRegisteredStudents.findAll({
        where: {
          add_drop_date: { [Op.like]: '%DROPPED%' }
        },
        attributes: ['stu_num', 'sports_course', 'term'],
        raw: true
      });
      const droppedSet = new Set(droppedRecords.map(r => `${r.stu_num}_${r.sports_course}_${r.term}`));

      // Protect loaded (external/offline) attendance from the drop filter
      let loadedActiveSetConsol = new Set();
      try {
        const loadedRecords = await SportsLoadedAttendance.findAll({
          where: { is_active: true },
          attributes: ['stu_num', 'sports_course', 'term'],
          raw: true,
        });
        loadedActiveSetConsol = new Set(loadedRecords.map(r =>
          `${(r.stu_num || '').trim()}_${(r.sports_course || '').trim()}_${r.term}`
        ));
      } catch (loadedErr) {
        console.warn('[ExportConsolidated] Warning fetching loaded attendance for drop-filter protection:', loadedErr.message);
      }

      const filteredRows = rows.filter(row => {
        if (isCancelledScheduledAttendance(row, cancelledScheduleKeys)) return false;
        const key = `${row.stu_num}_${row.sports_course}_${row.term}`;
        const keyTrimmed = `${(row.stu_num || '').trim()}_${(row.sports_course || '').trim()}_${row.term}`;
        if (loadedActiveSetConsol.has(keyTrimmed)) return true;
        return !droppedSet.has(key);
      });

      // 3. Aggregate Data
      const consolidatedData = {};
      filteredRows.forEach(row => {
        const key = `${row.stu_num}_${row.sports_course}_${row.term}`;
        if (!consolidatedData[key]) {
          consolidatedData[key] = {
            sports_course: row.sports_course,
            coach_name: row.coach_name,
            student_name: row.student_name,
            stu_num: row.stu_num,
            term: row.term,
            total_sessions: 0,
            total_present: 0,
            total_absent: 0,
            attendance_percentage: 0,
            grade: row.grade || null,
          };
        }
        consolidatedData[key].total_sessions += 1;
        if (row.attendance === 'P') consolidatedData[key].total_present += 1;
        else consolidatedData[key].total_absent += 1;
        if (row.grade && !consolidatedData[key].grade) {
          consolidatedData[key].grade = row.grade;
        }
      });

      // Calculate Percentages
      Object.keys(consolidatedData).forEach(key => {
        const item = consolidatedData[key];
        item.attendance_percentage = item.total_sessions > 0
          ? ((item.total_present / item.total_sessions) * 100).toFixed(2) + '%'
          : '0%';
      });

      // ─── Safety Net: Merge Loaded Attendance that may be missing ────────────
      // If loaded attendance records were NOT written to sports_attendance (e.g.
      // rebuild hasn't run, or failed for edge-case courses with no schedule),
      // inject them directly from sports_loaded_attendance so they always appear.
      try {
        const allLoadedRecords = await SportsLoadedAttendance.findAll({
          where: { is_active: true },
          raw: true,
        });
        const loadedCourses = [...new Set(allLoadedRecords.map(record => record.sports_course).filter(Boolean))];
        const loadedTerms = [...new Set(allLoadedRecords.map(record => Number(record.term)).filter(Number.isFinite))];
        const [loadedSchedules, holidayRanges] = loadedCourses.length && loadedTerms.length
          ? await Promise.all([
            SportsCourseSetup.findAll({
              where: {
                sports_course: { [Op.in]: loadedCourses },
                term: { [Op.in]: loadedTerms },
              },
              attributes: ['sports_course', 'term', 'date'],
              raw: true,
            }),
            HolidayList.findAll({ attributes: ['holiday', 'date', 'end_date'], raw: true }),
          ])
          : [[], []];
        const loadedCancelledScheduleKeys = getHolidayScheduleKeys(loadedSchedules, holidayRanges);

        for (const loaded of allLoadedRecords) {
          const stuNum = (loaded.stu_num || '').trim();
          const course = (loaded.sports_course || '').trim();
          const key = `${stuNum}_${course}_${loaded.term}`;

          // Skip if already present in consolidated data from sports_attendance
          // Check both raw and trimmed keys to handle CHAR padding
          const existing = Object.values(consolidatedData).some(item =>
            (item.stu_num || '').trim() === stuNum &&
            (item.sports_course || '').trim() === course &&
            Number(item.term) === Number(loaded.term)
          );

          if (existing || consolidatedData[key]) continue;

          // Not found — inject from loaded attendance directly
          const recordedAttended = parseInt(loaded.attended_count, 10) || 0;
          const recordedAbsent = parseInt(loaded.absent_count, 10) || 0;
          const cancelledSessions = loadedSchedules.filter(schedule =>
            schedule.sports_course === course &&
            Number(schedule.term) === Number(loaded.term) &&
            toISODate(schedule.date) <= getCurrentISTDate() &&
            loadedCancelledScheduleKeys.has(
              `${course}||${Number(loaded.term)}||${toISODate(schedule.date)}`
            )
          ).length;
          const total = Math.max(0, recordedAttended + recordedAbsent - cancelledSessions);
          const attended = Math.min(recordedAttended, total);
          const absent = Math.max(0, total - attended);
          const pct = total > 0 ? ((attended / total) * 100).toFixed(2) + '%' : (parseFloat(loaded.attendance_percentage || 0).toFixed(2) + '%');

          consolidatedData[key] = {
            sports_course: course,
            coach_name: loaded.coach_name || 'External Coach',
            student_name: loaded.student_name || stuNum,
            stu_num: stuNum,
            term: loaded.term,
            total_sessions: total,
            total_present: attended,
            total_absent: absent,
            attendance_percentage: pct,
            grade: loaded.calculated_grade || (parseFloat(pct) >= 75 ? 'S' : 'U'),
          };
        }
      } catch (loadedMergeErr) {
        console.warn('[ExportConsolidated] Warning merging loaded attendance safety net:', loadedMergeErr.message);
      }

      // ─── MasterClass Boost Data for Export ───────────────────────────────────
      // Fetch all boost records to merge into consolidated data
      let boostRows = [];
      let registrationRows = [];
      try {
        boostRows = await SportsMasterClassAttendanceBoost.findAll({
          where: { attended: true },
          raw: true,
        });
        registrationRows = await SportsMasterClassRegistration.findAll({
          include: [
            {
              model: SportsMasterClassEvent,
              as: 'event',
              attributes: ['event_name', 'event_date'],
            },
            {
              model: SportsMasterClassPaymentProcessing,
              as: 'paymentProcessing',
              attributes: ['extracted_utr', 'ocr_status', 'google_drive_file_url'],
            },
          ],
          raw: false,
        });
      } catch (boostErr) {
        console.error('Error fetching MC boost data for export (non-fatal):', boostErr.message);
      }

      // Build boost lookup by student, course, and term.
      const boostLookup = {};
      boostRows.forEach(b => {
        // Find matching registration to get boosted_sport_course
        const reg = registrationRows.find(r => r.id === b.registration_id);
        if (reg) {
          const key = `${b.stu_num}_${reg.boosted_sport_course}_${b.term}`;
          if (!boostLookup[key]) boostLookup[key] = 0;
          boostLookup[key] += parseFloat(b.boost_percentage || 10);
        }
      });

      // ─── Active Grade Overrides Lookup for Export ───────────────────────────
      let activeGradeOverrides = [];
      try {
        activeGradeOverrides = await SportsGradeOverride.findAll({
          where: { is_active: true },
          raw: true,
        });
      } catch (goErr) {
        console.error('Error fetching grade overrides for export (non-fatal):', goErr.message);
      }
      const gradeOverrideLookup = {};
      activeGradeOverrides.forEach(go => {
        gradeOverrideLookup[`${go.stu_num}_${go.sports_course}_${go.term}`] = go.new_grade;
      });

      // ─── Active Special Exemptions Lookup for Export (Sports Director) ──────
      let activeSpecialExemptions = [];
      try {
        activeSpecialExemptions = await SportsSpecialExemption.findAll({
          where: { is_active: true },
          raw: true,
        });
      } catch (exErr) {
        console.error('Error fetching special exemptions for export (non-fatal):', exErr.message);
      }
      const specialExemptionLookup = {};
      activeSpecialExemptions.forEach(ex => {
        specialExemptionLookup[`${ex.stu_num}_${ex.sports_course}_${ex.term}`] = ex;
      });

      // 4. Create Excel
      const workbook = new ExcelJS.Workbook();
      const worksheet = workbook.addWorksheet('Consolidated Report');
      worksheet.columns = [
        { header: 'Sports Course', key: 'sports_course', width: 40 },
        { header: 'Coach Name', key: 'coach_name', width: 25 },
        { header: 'Student Name', key: 'student_name', width: 30 },
        { header: 'Student Number', key: 'stu_num', width: 15 },
        { header: 'Term', key: 'term', width: 15 },
        { header: 'Total Sessions', key: 'total_sessions', width: 15 },
        { header: 'Total Present', key: 'total_present', width: 15 },
        { header: 'Total Absent', key: 'total_absent', width: 15 },
        { header: 'Base Attendance %', key: 'attendance_percentage', width: 20 },
        { header: 'MC Boost %', key: 'mc_boost', width: 12 },
        { header: 'Sports Director Percentage', key: 'sports_director_percentage', width: 24 },
        { header: 'Sports Director Comment', key: 'sports_director_comment', width: 35 },
        { header: 'Final %', key: 'final_percentage', width: 12 },
        { header: 'Attendance Breakdown', key: 'breakdown', width: 35 },
        { header: 'Grade', key: 'grade', width: 10 },
      ];
      worksheet.getRow(1).font = { bold: true };
      worksheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9EAD3' } };
      Object.values(consolidatedData).forEach(item => {
        const boostKey = `${item.stu_num}_${item.sports_course}_${item.term}`;
        const boostPct = boostLookup[boostKey] || 0;
        const specialEx = specialExemptionLookup[boostKey];
        const exPct = specialEx ? parseFloat(specialEx.exemption_percentage || 0) : 0;
        const exComment = specialEx ? specialEx.comment : '';
        const basePct = parseFloat(item.attendance_percentage) || 0;
        const finalPct = Math.min(100, basePct + boostPct + exPct);
        const naturalGrade = finalPct >= 75 ? 'S' : 'U';
        const finalGrade = gradeOverrideLookup[boostKey] || (specialEx ? specialEx.new_grade : (item.grade || naturalGrade));

        let breakdownParts = [`${basePct.toFixed(0)}% base`];
        if (boostPct > 0) breakdownParts.push(`${boostPct}% MC`);
        if (exPct > 0) breakdownParts.push(`${exPct}% SD Exemption`);

        worksheet.addRow({
          ...item,
          mc_boost: boostPct > 0 ? `+${boostPct}%` : '',
          sports_director_percentage: exPct > 0 ? `+${exPct}%` : '',
          sports_director_comment: exComment || '',
          final_percentage: `${finalPct.toFixed(2)}%`,
          breakdown: (boostPct > 0 || exPct > 0) ? breakdownParts.join(' + ') : item.attendance_percentage,
          grade: finalGrade,
        });
      });

      addCancelledHolidayWorksheet(workbook, rows, cancelledHolidayDetails);

      // ─── MasterClassAttendance worksheet ──────────────────────────────────────
      const mcSheet = workbook.addWorksheet('MasterClassAttendance');
      mcSheet.columns = [
        { header: 'Student Number', key: 'stu_num', width: 15 },
        { header: 'Student Name', key: 'student_name', width: 30 },
        { header: 'Boosted Sport Course', key: 'boosted_sport_course', width: 40 },
        { header: 'Event Name', key: 'event_name', width: 30 },
        { header: 'Event Date', key: 'event_date', width: 15 },
        { header: 'Attended', key: 'attended', width: 10 },
        { header: 'Boost %', key: 'boost_pct', width: 10 },
        { header: 'QR Account Used', key: 'qr_account', width: 20 },
        { header: 'UTR', key: 'utr', width: 18 },
        { header: 'Extracted UTR', key: 'extracted_utr', width: 18 },
        { header: 'OCR Status', key: 'ocr_status', width: 18 },
        { header: 'Screenshot (Drive Link)', key: 'drive_link', width: 40 },
      ];
      mcSheet.getRow(1).font = { bold: true };
      mcSheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9EAD3' } };

      registrationRows.forEach(reg => {
        const regData = reg.toJSON ? reg.toJSON() : reg;
        const matchingBoost = boostRows.find(b => b.registration_id === regData.id);
        const payProc = regData.paymentProcessing || {};
        mcSheet.addRow({
          stu_num: regData.stu_num,
          student_name: regData.student_name,
          boosted_sport_course: regData.boosted_sport_course,
          event_name: regData.event?.event_name || regData.event_uid,
          event_date: regData.event?.event_date ? new Date(regData.event.event_date).toLocaleDateString('en-IN') : '',
          attended: matchingBoost ? 'Y' : 'N',
          boost_pct: matchingBoost ? `+${matchingBoost.boost_percentage}%` : '',
          qr_account: regData.qr_account_name || '',
          utr: regData.transaction_id || '',
          extracted_utr: payProc.extracted_utr || '',
          ocr_status: payProc.ocr_status || '',
          drive_link: payProc.google_drive_file_url || '',
        });
      });

      // ─── MC Payment Reconciliation worksheet ──────────────────────────────
      const reconSheet = workbook.addWorksheet('MC Payment Reconciliation');
      reconSheet.columns = [
        { header: 'Account Holder Name', key: 'account_name', width: 25 },
        { header: 'UPI VPA', key: 'upi_vpa', width: 25 },
        { header: 'Number of Registrations', key: 'reg_count', width: 22 },
        { header: 'Total Expected', key: 'total_expected', width: 18 },
        { header: 'OCR-Verified Count', key: 'ocr_verified_count', width: 20 },
        { header: 'Needs Review Count', key: 'needs_review_count', width: 20 },
      ];
      reconSheet.getRow(1).font = { bold: true };
      reconSheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9EAD3' } };

      // Group registrations by qr_account_name
      const accountGroups = {};
      registrationRows.forEach(reg => {
        const regData = reg.toJSON ? reg.toJSON() : reg;
        const accName = regData.qr_account_name || 'Unknown';
        if (!accountGroups[accName]) {
          accountGroups[accName] = { count: 0, totalFee: 0, ocrVerifiedCount: 0, needsReviewCount: 0 };
        }
        accountGroups[accName].count += 1;
        accountGroups[accName].totalFee += parseFloat(regData.fee_charged || 200);

        const ocrStatus = regData.paymentProcessing?.ocr_status;
        if (ocrStatus === 'COMPLETED') {
          accountGroups[accName].ocrVerifiedCount += 1;
        } else if (ocrStatus === 'FAILED' || ocrStatus === 'DUPLICATE_FLAGGED') {
          accountGroups[accName].needsReviewCount += 1;
        }
      });

      // Try to get UPI VPA from QR codes table
      let qrVpaMap = {};
      try {
        const SportsMasterClassQrCode = require('../models/SportsMasterClassQrCode');
        const qrCodes = await SportsMasterClassQrCode.findAll({ raw: true });
        qrCodes.forEach(qr => { qrVpaMap[qr.account_holder_name] = qr.upi_vpa; });
      } catch (e) { /* non-fatal */ }

      Object.entries(accountGroups).forEach(([accName, data]) => {
        reconSheet.addRow({
          account_name: accName,
          upi_vpa: qrVpaMap[accName] || '',
          reg_count: data.count,
          total_expected: `₹${data.totalFee.toLocaleString()}`,
          ocr_verified_count: data.ocrVerifiedCount,
          needs_review_count: data.needsReviewCount,
        });
      });

      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', 'attachment; filename=Sports_Consolidated_Attendance.xlsx');
      // Let the frontend know if it had to wait for a rebuild
      if (waited) {
        res.setHeader('X-Rebuild-Waited', 'true');
      }
      await workbook.xlsx.write(res);
      res.end();
    } catch (error) {
      console.error('Error exporting consolidated attendance:', error);
      res.status(500).json({ message: 'Error exporting consolidated data', error: error.message });
    }
  },

  // ─── Manual Attendance Override (Absent ↔ Present toggle) ───────────────────
  async overrideAttendance(req, res) {
    try {
      let { stu_num, sports_course, term, punchdate, reason, custom_reason, action } = req.body;
      const user = req.user;

      stu_num = (stu_num || '').trim();
      sports_course = (sports_course || '').trim();
      punchdate = (punchdate || '').trim();

      // 1. Role validation
      if (!ALLOWED_OVERRIDE_ROLES.includes(user.role)) {
        return res.status(403).json({ message: 'You do not have permission to override attendance.' });
      }

      // 2. Action validation
      if (!action || !['override', 'revert'].includes(action)) {
        return res.status(400).json({ message: 'Invalid action. Use "override" or "revert".' });
      }

      // 3. Reason validation (only required for 'override', not for 'revert')
      if (action === 'override') {
        if (!reason || !OVERRIDE_REASONS[reason]) {
          return res.status(400).json({ message: 'Invalid override reason.', validReasons: Object.keys(OVERRIDE_REASONS) });
        }
        if (reason === 'OTHER' && user.role !== 'admin' && !custom_reason) {
          return res.status(400).json({ message: 'Please provide reason details for Other.' });
        }
      }

      // 4. Validate required primary identifiers
      if (!stu_num || !sports_course || !punchdate) {
        return res.status(400).json({ message: 'Missing required fields: stu_num, sports_course, punchdate, action' });
      }

      // 5. Find the attendance record (try with term first if provided, else fallback without term)
      const whereClause = { stu_num, sports_course, punchdate };
      if (term !== undefined && term !== null && term !== '') {
        whereClause.term = term;
      }

      let attendanceRecord = await SportsAttendance.findOne({
        where: whereClause,
        raw: true,
      });

      // Fallback: If not found with term, query by stu_num, sports_course, punchdate
      if (!attendanceRecord && whereClause.term !== undefined) {
        attendanceRecord = await SportsAttendance.findOne({
          where: { stu_num, sports_course, punchdate },
          raw: true,
        });
      }

      if (!attendanceRecord) {
        return res.status(404).json({ message: 'Attendance record not found for this student, course, and date.' });
      }

      // Ensure term is determined from the found attendance record
      term = attendanceRecord.term;

      // 6. Coach scoping — SportsFaculty/SportsVisitingFaculty can only edit their own sports
      if (user.role === 'SportsFaculty' || user.role === 'SportsVisitingFaculty') {
        const coachNameLower = (attendanceRecord.coach_name || '').toLowerCase();
        const usernameLower = (user.username || '').toLowerCase();
        const empNameLower = (user.employeeName || '').toLowerCase();
        const coachMatches = coachNameLower === usernameLower || (empNameLower && coachNameLower === empNameLower);

        if (!coachMatches) {
          return res.status(403).json({
            message: 'You can only edit attendance for your own sports.',
            your_username: user.username,
            record_coach: attendanceRecord.coach_name,
          });
        }
      }

      if (action === 'override') {
        // Only absent records can be overridden (not biometric Present)
        if (attendanceRecord.attendance === 'P' && attendanceRecord.punchtime) {
          return res.status(400).json({ message: 'Cannot override biometric Present attendance.' });
        }
        // Check if already overridden (active override exists)
        const existingOverride = await SportsAttendanceOverride.findOne({
          where: { stu_num, sports_course, term, punchdate, is_active: true },
        });
        if (existingOverride) {
          return res.status(400).json({ message: 'This attendance is already overridden.' });
        }

        // Upsert override record
        await SportsAttendanceOverride.upsert({
          stu_num,
          sports_course,
          term,
          punchdate,
          original_attendance: 'A',
          new_attendance: 'P',
          is_active: true,
          override_reason: reason,
          custom_reason: custom_reason ? custom_reason.trim() : null,
          overridden_by_user_id: user.userId || user.id || 0,
          overridden_by_username: user.username || user.employeeName || 'Unknown',
          overridden_by_role: user.role || user.userType || 'admin',
          reverted_by_user_id: null,
          reverted_by_username: null,
          reverted_at: null,
          student_name: attendanceRecord.student_name,
          coach_name: attendanceRecord.coach_name,
        });

        // Immediately update sports_attendance so it's visible before next cron tick
        await SportsAttendance.update(
          { attendance: 'P', punchtime: null },
          { where: { stu_num, sports_course, term, punchdate } }
        );

      } else if (action === 'revert') {
        // Only manual overrides can be reverted (verify active override exists)
        const existingOverride = await SportsAttendanceOverride.findOne({
          where: { stu_num, sports_course, term, punchdate, is_active: true },
        });
        if (!existingOverride) {
          return res.status(400).json({ message: 'No active override found to revert.' });
        }

        // Mark override as reverted
        await existingOverride.update({
          is_active: false,
          reverted_by_user_id: user.userId || user.id || 0,
          reverted_by_username: user.username || user.employeeName || 'Unknown',
          reverted_at: new Date(),
        });

        // Immediately revert attendance back to Absent
        await SportsAttendance.update(
          { attendance: 'A' },
          { where: { stu_num, sports_course, term, punchdate } }
        );

      }

      // Invalidate Redis cache for this student
      await redisClient.del(`sportsAttendanceStudent:${stu_num}`);

      // Return fresh calendar data
      const updatedDetails = await getStudentCalendar(stu_num);
      res.json({ success: true, action, data: updatedDetails });

    } catch (error) {
      console.error('Error in overrideAttendance:', error);
      res.status(500).json({ message: 'Error processing attendance override', error: error.message });
    }
  },

  // ─── Override Audit Logs ────────────────────────────────────────────────────
  async getOverrideLogs(req, res) {
    try {
      const {
        page = 1,
        limit = 50,
        search = '',
        sports_course = '',
        status = '', // 'active', 'reverted', or '' for all
      } = req.query;

      const offset = (parseInt(page) - 1) * parseInt(limit);
      const where = {};

      if (search) {
        where[Op.or] = [
          { stu_num: { [Op.iLike]: `%${search}%` } },
          { student_name: { [Op.iLike]: `%${search}%` } },
          { overridden_by_username: { [Op.iLike]: `%${search}%` } },
          { custom_reason: { [Op.iLike]: `%${search}%` } },
        ];
      }

      if (sports_course) {
        where.sports_course = sports_course;
      }

      if (status === 'active') {
        where.is_active = true;
      } else if (status === 'reverted') {
        where.is_active = false;
      }

      const { count, rows } = await SportsAttendanceOverride.findAndCountAll({
        where,
        order: [['created_at', 'DESC']],
        limit: parseInt(limit),
        offset,
        raw: true,
      });

      // Map reason codes to display text and ensure timestamps are normalized
      const logsWithReasonText = rows.map(row => {
        const createdAt = row.created_at || row.createdAt;
        const updatedAt = row.updated_at || row.updatedAt;
        return {
          ...row,
          created_at: createdAt,
          createdAt: createdAt,
          updated_at: updatedAt,
          updatedAt: updatedAt,
          override_reason_text: OVERRIDE_REASONS[row.override_reason] || row.override_reason,
          custom_reason: row.custom_reason || null,
        };
      });

      res.json({
        data: logsWithReasonText,
        total: count,
        page: parseInt(page),
        pages: Math.ceil(count / parseInt(limit)),
      });
    } catch (error) {
      console.error('Error fetching override logs:', error);
      res.status(500).json({ message: 'Error fetching override logs', error: error.message });
    }
  },

  // ─── Manual Grade Override (U ↔ S toggle / assignment) ───────────────────────
  async overrideGrade(req, res) {
    try {
      let { stu_num, sports_course, term, new_grade, reason, custom_reason, action } = req.body;
      const user = req.user;

      stu_num = (stu_num || '').trim();
      sports_course = (sports_course || '').trim();
      new_grade = (new_grade || '').trim().toUpperCase();

      // 1. Role validation
      if (!ALLOWED_OVERRIDE_ROLES.includes(user.role)) {
        return res.status(403).json({ message: 'You do not have permission to override grades.' });
      }

      // 2. Action validation
      if (!action || !['override', 'revert'].includes(action)) {
        return res.status(400).json({ message: 'Invalid action. Use "override" or "revert".' });
      }

      // 3. Reason validation
      if (action === 'override') {
        if (!new_grade || !['S', 'U'].includes(new_grade)) {
          return res.status(400).json({ message: 'Invalid grade. Grade must be "S" or "U".' });
        }
        if (!reason || !OVERRIDE_REASONS[reason]) {
          return res.status(400).json({ message: 'Invalid override reason.', validReasons: Object.keys(OVERRIDE_REASONS) });
        }
        if (reason === 'OTHER' && user.role !== 'admin' && !custom_reason) {
          return res.status(400).json({ message: 'Please provide reason details for Other.' });
        }
      }

      // 4. Validate required primary identifiers
      if (!stu_num || !sports_course) {
        return res.status(400).json({ message: 'Missing required fields: stu_num, sports_course, action' });
      }

      // 5. Find an attendance record to confirm course & term
      const whereClause = { stu_num, sports_course };
      if (term !== undefined && term !== null && term !== '') {
        whereClause.term = term;
      }

      let attendanceRecord = await SportsAttendance.findOne({
        where: whereClause,
        raw: true,
      });

      if (!attendanceRecord) {
        return res.status(404).json({ message: 'Attendance records not found for this student and course.' });
      }

      term = attendanceRecord.term;

      // 6. Coach scoping
      if (user.role === 'SportsFaculty' || user.role === 'SportsVisitingFaculty') {
        const coachNameLower = (attendanceRecord.coach_name || '').toLowerCase();
        const usernameLower = (user.username || '').toLowerCase();
        const empNameLower = (user.employeeName || '').toLowerCase();
        const coachMatches = coachNameLower === usernameLower || (empNameLower && coachNameLower === empNameLower);

        if (!coachMatches) {
          return res.status(403).json({
            message: 'You can only edit grades for your own sports.',
            your_username: user.username,
            record_coach: attendanceRecord.coach_name,
          });
        }
      }

      if (action === 'override') {
        const currentGrade = attendanceRecord.grade || (new_grade === 'S' ? 'U' : 'S');

        await SportsGradeOverride.upsert({
          stu_num,
          sports_course,
          term,
          original_grade: currentGrade,
          new_grade,
          is_active: true,
          override_reason: reason,
          custom_reason: custom_reason ? custom_reason.trim() : null,
          overridden_by_user_id: user.userId || user.id || 0,
          overridden_by_username: user.username || user.employeeName || 'Unknown',
          overridden_by_role: user.role || user.userType || 'admin',
          reverted_by_user_id: null,
          reverted_by_username: null,
          reverted_at: null,
          student_name: attendanceRecord.student_name,
          coach_name: attendanceRecord.coach_name,
        });

        // Immediately update sports_attendance records
        await SportsAttendance.update(
          { grade: new_grade },
          { where: { stu_num, sports_course, term } }
        );

      } else if (action === 'revert') {
        const existingOverride = await SportsGradeOverride.findOne({
          where: { stu_num, sports_course, term, is_active: true },
        });

        if (!existingOverride) {
          return res.status(400).json({ message: 'No active grade override found to revert.' });
        }

        await existingOverride.update({
          is_active: false,
          reverted_by_user_id: user.userId || user.id || 0,
          reverted_by_username: user.username || user.employeeName || 'Unknown',
          reverted_at: new Date(),
        });

        // Recompute natural grade
        const allCourseRows = await SportsAttendance.findAll({
          where: { stu_num, sports_course, term },
          raw: true,
        });
        const total = allCourseRows.length;
        const present = allCourseRows.filter(r => r.attendance === 'P').length;
        const basePct = total > 0 ? (present / total) * 100 : 100;
        
        let mcBoost = 0;
        try {
          const boostRows = await SportsMasterClassAttendanceBoost.findAll({
            where: { stu_num, attended: true },
            include: [{
              model: SportsMasterClassRegistration,
              as: 'registration',
              where: { boosted_sport_course: sports_course },
            }],
            raw: true,
          });
          mcBoost = boostRows.reduce((sum, b) => sum + parseFloat(b.boost_percentage || 10), 0);
        } catch (e) {}

        const naturalGrade = (basePct + mcBoost) >= 75 ? 'S' : 'U';

        await SportsAttendance.update(
          { grade: naturalGrade },
          { where: { stu_num, sports_course, term } }
        );
      }

      await redisClient.del(`sportsAttendanceStudent:${stu_num}`);
      await redisClient.del('sportsAttendanceAll');

      const updatedDetails = await getStudentCalendar(stu_num);
      res.json({ success: true, action, data: updatedDetails });

    } catch (error) {
      console.error('Error in overrideGrade:', error);
      res.status(500).json({ message: 'Error processing grade override', error: error.message });
    }
  },

  // ─── Grade Override Audit Logs ──────────────────────────────────────────────
  async getGradeOverrideLogs(req, res) {
    try {
      const {
        page = 1,
        limit = 50,
        search = '',
        sports_course = '',
        term = '',
        status = '',
      } = req.query;

      const offset = (parseInt(page) - 1) * parseInt(limit);
      const where = {};

      if (search) {
        where[Op.or] = [
          { stu_num: { [Op.iLike]: `%${search}%` } },
          { student_name: { [Op.iLike]: `%${search}%` } },
          { overridden_by_username: { [Op.iLike]: `%${search}%` } },
          { custom_reason: { [Op.iLike]: `%${search}%` } },
        ];
      }

      if (sports_course) {
        where.sports_course = sports_course;
      }

      if (term) {
        const selectedTerm = parseSportsTerm(term);
        if (!selectedTerm) {
          return res.status(400).json({ message: 'Term must be a positive whole number.' });
        }
        where.term = selectedTerm;
      }

      if (status === 'active') {
        where.is_active = true;
      } else if (status === 'reverted') {
        where.is_active = false;
      }

      const { count, rows } = await SportsGradeOverride.findAndCountAll({
        where,
        order: [['created_at', 'DESC']],
        limit: parseInt(limit),
        offset,
        raw: true,
      });

      const logsWithReasonText = rows.map(row => {
        const createdAt = row.created_at || row.createdAt;
        const updatedAt = row.updated_at || row.updatedAt;
        return {
          ...row,
          created_at: createdAt,
          createdAt: createdAt,
          updated_at: updatedAt,
          updatedAt: updatedAt,
          override_reason_text: OVERRIDE_REASONS[row.override_reason] || row.override_reason,
          custom_reason: row.custom_reason || null,
        };
      });

      res.json({
        data: logsWithReasonText,
        total: count,
        page: parseInt(page),
        pages: Math.ceil(count / parseInt(limit)),
      });
    } catch (error) {
      console.error('Error fetching grade override logs:', error);
      res.status(500).json({ message: 'Error fetching grade override logs', error: error.message });
    }
  },

  // ─── Get Students with 'U' Grade from Consolidated Attendance ───────────────
  async getUGradeStudents(req, res) {
    try {
      let {
        page = 1,
        limit = 25,
        search = '',
        sports_course = '',
        coach_name = '',
        percentage = '',
        term: termFilter = '',
        exemption_status = 'all', // 'all', 'exempted'
      } = req.query;

      const pageNum = Math.max(1, parseInt(page) || 1);
      const limitNum = Math.max(1, parseInt(limit) || 25);
      const offset = (pageNum - 1) * limitNum;

      // 1. Fetch active special exemptions (Sports Director / SportsSuperAdmin)
      let activeExemptions = [];
      try {
        activeExemptions = await SportsSpecialExemption.findAll({
          where: { is_active: true },
          raw: true,
        });
      } catch (exErr) {
        console.error('Error fetching special exemptions:', exErr.message);
      }
      const exemptionMap = {};
      activeExemptions.forEach(ex => {
        exemptionMap[exemptionKey(ex.stu_num, ex.sports_course, ex.term)] = ex;
      });

      // 2. Fetch MasterClass boosts
      let mcBoostRows = [];
      try {
        mcBoostRows = await SportsMasterClassAttendanceBoost.findAll({
          where: { attended: true },
          raw: true,
        });
      } catch (e) {
        console.error('Error fetching MC boosts (non-fatal):', e.message);
      }
      const mcBoostMap = {};
      mcBoostRows.forEach(b => {
        const key = exemptionKey(b.stu_num, b.boosted_sport_course, b.term);
        mcBoostMap[key] = (mcBoostMap[key] || 0) + parseFloat(b.boost_percentage || 10);
      });

      // 3. Fetch active grade overrides
      let gradeOverrides = [];
      try {
        gradeOverrides = await SportsGradeOverride.findAll({
          where: { is_active: true },
          raw: true,
        });
      } catch (e) {
        console.error('Error fetching grade overrides (non-fatal):', e.message);
      }
      const gradeOverrideMap = {};
      gradeOverrides.forEach(go => {
        gradeOverrideMap[exemptionKey(go.stu_num, go.sports_course, go.term)] = go.new_grade;
      });

      // 4. Query raw attendance rows from app.sports_attendance
      const rawQuery = `
        SELECT sports_course, coach_name, student_name, stu_num, attendance, grade, term, punchdate
        FROM app.sports_attendance sa
      `;
      const allRows = await SportsAttendance.sequelize.query(rawQuery, { type: Sequelize.QueryTypes.SELECT });
      const cancelledScheduleKeys = await getCancelledScheduleKeysForRows(allRows);

      // 5. Exclude dropped students — but protect loaded (external/offline) attendance
      let droppedSet = new Set();
      try {
        const droppedRecords = await SportsRegisteredStudents.findAll({
          where: {
            add_drop_date: { [Op.like]: '%DROPPED%' }
          },
          attributes: ['stu_num', 'sports_course', 'term'],
          raw: true,
        });
        droppedSet = new Set(droppedRecords.map(r => exemptionKey(r.stu_num, r.sports_course, r.term)));
      } catch (dropErr) {
        console.error('Error querying dropped records:', dropErr.message);
      }

      // Protect loaded (external/offline) attendance from the drop filter
      let loadedActiveSetUGrade = new Set();
      try {
        const loadedRecords = await SportsLoadedAttendance.findAll({
          where: { is_active: true },
          attributes: ['stu_num', 'sports_course', 'term'],
          raw: true,
        });
        loadedActiveSetUGrade = new Set(loadedRecords.map(r => exemptionKey(r.stu_num, r.sports_course, r.term)));
      } catch (loadedErr) {
        console.warn('[UGradeStudents] Warning fetching loaded attendance for drop-filter protection:', loadedErr.message);
      }

      const activeRows = allRows.filter(row => {
        if (isCancelledScheduledAttendance(row, cancelledScheduleKeys)) return false;
        const key = exemptionKey(row.stu_num, row.sports_course, row.term);
        if (loadedActiveSetUGrade.has(key)) return true;
        return !droppedSet.has(key);
      });

      // 6. Aggregate separately by student, sports course, and term.
      const consolidatedMap = {};
      activeRows.forEach(row => {
        const parsedTerm = parseSportsTerm(row.term);
        if (!parsedTerm) return;
        const key = exemptionKey(row.stu_num, row.sports_course, parsedTerm);
        if (!consolidatedMap[key]) {
          consolidatedMap[key] = {
            stu_num: row.stu_num,
            student_name: row.student_name,
            sports_course: row.sports_course,
            coach_name: row.coach_name || 'N/A',
            term: parsedTerm,
            total_sessions: 0,
            present_sessions: 0,
            absent_sessions: 0,
            recorded_grade: row.grade || null,
          };
        }
        consolidatedMap[key].total_sessions += 1;
        if (row.attendance === 'P') {
          consolidatedMap[key].present_sessions += 1;
        } else {
          consolidatedMap[key].absent_sessions += 1;
        }
        if (row.grade && !consolidatedMap[key].recorded_grade) {
          consolidatedMap[key].recorded_grade = row.grade;
        }
      });

      // 7. Calculate consolidated percentage and identify U-grade / exempted students
      let enriched = Object.values(consolidatedMap).map(item => {
        const total = item.total_sessions;
        const present = item.present_sessions;
        const absent = item.absent_sessions;
        const basePct = total > 0 ? Math.round((present / total) * 100) : 0;

        const key = exemptionKey(item.stu_num, item.sports_course, item.term);
        const mcBoost = mcBoostMap[key] || 0;
        const specialEx = exemptionMap[key] || null;
        const exPct = specialEx ? parseFloat(specialEx.exemption_percentage || 0) : 0;

        const naturalBasePct = Math.min(100, Math.round(basePct + mcBoost));
        const finalPct = Math.min(100, Math.round(naturalBasePct + exPct));
        const naturalGrade = finalPct >= 75 ? 'S' : 'U';
        const gradeOverride = gradeOverrideMap[key] || null;
        const finalGrade = gradeOverride || (specialEx ? specialEx.new_grade : (item.recorded_grade || naturalGrade));

        const isNaturallyU = naturalBasePct < 75 || item.recorded_grade === 'U';

        return {
          stu_num: item.stu_num,
          student_name: item.student_name,
          sports_course: item.sports_course,
          coach_name: item.coach_name,
          term: item.term,
          total_sessions: total,
          present_sessions: present,
          absent_sessions: absent,
          base_percentage: basePct,
          mc_boost_percentage: mcBoost,
          exemption_percentage: exPct,
          final_percentage: finalPct,
          grade: finalGrade,
          natural_grade: naturalGrade,
          special_exemption: specialEx,
          has_exemption: Boolean(specialEx),
          is_u_grade: isNaturallyU,
        };
      });

      // 8. Filter down strictly to U-grade students and students who have had exemptions granted.
      const availableTerms = [...new Set(enriched.map(item => item.term))].sort((a, b) => a - b);
      let allUGradeStudents = enriched.filter(item => item.is_u_grade || item.has_exemption);
      if (termFilter) {
        const selectedTerm = parseSportsTerm(termFilter);
        if (!selectedTerm) {
          return res.status(400).json({ message: 'Term must be a positive whole number.' });
        }
        allUGradeStudents = allUGradeStudents.filter(item => Number(item.term) === selectedTerm);
      }

      // Compute top-level stats
      const totalUGradeCount = allUGradeStudents.length;
      const exemptionsAppliedCount = allUGradeStudents.filter(e => e.has_exemption).length;

      // 9. Apply search, course, coach, and status filters
      let filtered = allUGradeStudents;

      if (exemption_status === 'exempted') {
        filtered = filtered.filter(item => item.has_exemption);
      }

      if (sports_course) {
        filtered = filtered.filter(item => item.sports_course === sports_course);
      }

      if (coach_name) {
        filtered = filtered.filter(item => item.coach_name === coach_name);
      }

      if (termFilter) {
        filtered = filtered.filter(item => Number(item.term) === Number(termFilter));
      }

      if (percentage && percentage !== 'all') {
        const pStr = percentage.toString().trim();
        if (pStr.includes('-')) {
          const [pMin, pMax] = pStr.split('-').map(Number);
          filtered = filtered.filter(item => {
            const pct = item.final_percentage !== undefined ? item.final_percentage : item.base_percentage;
            return pct >= pMin && pct <= pMax;
          });
        } else if (pStr.startsWith('<')) {
          const val = parseFloat(pStr.replace('<', '').trim());
          filtered = filtered.filter(item => {
            const pct = item.final_percentage !== undefined ? item.final_percentage : item.base_percentage;
            return pct < val;
          });
        } else if (pStr.startsWith('>=')) {
          const val = parseFloat(pStr.replace('>=', '').trim());
          filtered = filtered.filter(item => {
            const pct = item.final_percentage !== undefined ? item.final_percentage : item.base_percentage;
            return pct >= val;
          });
        } else {
          const num = parseFloat(pStr);
          if (!isNaN(num)) {
            filtered = filtered.filter(item => {
              const pct = item.final_percentage !== undefined ? item.final_percentage : item.base_percentage;
              return Math.round(pct) === Math.round(num);
            });
          }
        }
      }

      if (search && search.trim()) {
        const s = search.trim().toLowerCase();
        filtered = filtered.filter(item =>
          (item.stu_num && item.stu_num.toLowerCase().includes(s)) ||
          (item.student_name && item.student_name.toLowerCase().includes(s)) ||
          (item.sports_course && item.sports_course.toLowerCase().includes(s)) ||
          (item.coach_name && item.coach_name.toLowerCase().includes(s))
        );
      }

      // Sort by student, course, and term.
      filtered.sort((a, b) => {
        const nameA = (a.student_name || '').toLowerCase();
        const nameB = (b.student_name || '').toLowerCase();
        if (nameA !== nameB) return nameA.localeCompare(nameB);
        const courseOrder = (a.sports_course || '').localeCompare(b.sports_course || '');
        return courseOrder || Number(a.term) - Number(b.term);
      });

      const total = filtered.length;
      const paginated = filtered.slice(offset, offset + limitNum);

      res.json({
        data: paginated,
        total,
        page: pageNum,
        pages: Math.ceil(total / limitNum) || 1,
        stats: {
          total_u_grade: totalUGradeCount,
          exemptions_applied: exemptionsAppliedCount,
        },
        available_terms: availableTerms,
      });
    } catch (error) {
      console.error('Error fetching consolidated U-grade students:', error);
      res.status(500).json({ message: 'Error fetching consolidated U-grade students', error: error.message });
    }
  },

  // ─── Special Exemptions: Apply / Multi-Edit ──────────────────────────────────
  async applySpecialExemption(req, res) {
    try {
      const user = req.user;
      if (!ALLOWED_EXEMPTION_ROLES.includes(user.role)) {
        return res.status(403).json({
          message: 'Only Sports Director / SportsSuperAdmin and Admin can grant special exemptions.',
        });
      }

      let {
        students = [],
        stu_num,
        sports_course,
        term,
        student_name,
        coach_name,
        exemption_percentage,
        comment,
      } = req.body;

      // Handle single-student request format if students array wasn't provided
      if ((!students || students.length === 0) && stu_num && sports_course && term) {
        students = [{ stu_num, sports_course, term, student_name, coach_name }];
      }

      const exPct = parseFloat(exemption_percentage);
      if (isNaN(exPct) || exPct <= 0 || exPct > 100) {
        return res.status(400).json({ message: 'Exemption percentage must be a number between 1 and 100.' });
      }

      if (!comment || !comment.trim()) {
        return res.status(400).json({ message: 'An open comment / justification is required from Sports Director.' });
      }

      if (!Array.isArray(students) || students.length === 0) {
        return res.status(400).json({ message: 'Please select at least one student.' });
      }

      const invalidTarget = students.find(item =>
        !item.stu_num || !item.sports_course || !parseSportsTerm(item.term)
      );
      if (invalidTarget) {
        return res.status(400).json({
          message: 'Every selected student must include a student ID, sports course, and valid term.',
        });
      }

      const appliedResults = [];
      for (const item of students) {
        appliedResults.push(
          await applySpecialExemptionToStudent(item, exPct, comment.trim(), user)
        );
      }

      await redisClient.del('sportsAttendanceAll');

      res.json({
        success: true,
        message: `Successfully applied +${exPct}% special exemption to ${appliedResults.length} student course(s). Grade updated to passing 'S' if final percentage reached 75%.`,
        count: appliedResults.length,
        data: appliedResults,
      });
    } catch (error) {
      console.error('Error in applySpecialExemption:', error);
      res.status(500).json({ message: 'Error applying special exemption', error: error.message });
    }
  },

  async importSpecialExemptionsFromGoogleSheet(req, res) {
    try {
      if (!ALLOWED_EXEMPTION_ROLES.includes(req.user.role)) {
        return res.status(403).json({
          message: 'Only Sports Director / SportsSuperAdmin and Admin can grant special exemptions.',
        });
      }

      const sheets = await getSportsGoogleSheetsClient();
      let sheetRows;
      try {
        const result = await sheets.spreadsheets.values.get({
          spreadsheetId: SPORTS_WORKBOOK_ID,
          range: `'${SPORTS_EXEMPTION_SHEET}'!A:Z`,
        });
        sheetRows = result.data.values;
      } catch (fetchError) {
        return res.status(400).json({
          message: `Could not fetch the "${SPORTS_EXEMPTION_SHEET}" tab from the sports workbook. Verify the tab name and Google Sheet access. ${fetchError.message}`,
        });
      }

      if (!sheetRows?.length) {
        return res.status(400).json({ message: `No data found in the "${SPORTS_EXEMPTION_SHEET}" tab.` });
      }

      const headerIndexes = new Map(
        sheetRows[0].map((header, index) => [normalizeSheetHeader(header), index])
      );
      const requiredColumns = ['studentid', 'percentage', 'comment', 'term'];
      const missingColumns = requiredColumns.filter(column => !headerIndexes.has(column));
      if (missingColumns.length) {
        return res.status(400).json({
          message: `Missing required column(s): ${missingColumns.join(', ')}. Expected Student_ID, Percentage, Comment, and Term.`,
        });
      }

      const rows = [];
      const validationErrors = [];
      const seenStudentTerms = new Set();
      for (let index = 1; index < sheetRows.length; index += 1) {
        const row = sheetRows[index] || [];
        if (!row.some(cell => String(cell || '').trim())) continue;

        const stuNum = String(row[headerIndexes.get('studentid')] || '').trim().replace(/\.0$/, '');
        const percentageValue = String(row[headerIndexes.get('percentage')] || '').trim();
        const percentageMatch = percentageValue.match(/^(\d+(?:\.\d+)?)\s*%?$/);
        const percentage = percentageMatch ? Number(percentageMatch[1]) : Number.NaN;
        const comment = String(row[headerIndexes.get('comment')] || '').trim();
        const term = parseSportsTerm(row[headerIndexes.get('term')]);
        const rowErrors = [];
        if (!stuNum) rowErrors.push('Student_ID is required');
        if (!Number.isFinite(percentage) || percentage <= 0 || percentage > 100) {
          rowErrors.push('Percentage must be greater than 0 and at most 100');
        }
        if (!comment) rowErrors.push('Comment is required');
        if (!term) rowErrors.push('Term must be a positive whole number');

        const studentTermKey = `${stuNum}_${term}`;
        if (stuNum && term && seenStudentTerms.has(studentTermKey)) {
          rowErrors.push('Student_ID and Term must not be duplicated');
        }
        if (stuNum && term) seenStudentTerms.add(studentTermKey);

        if (rowErrors.length) {
          validationErrors.push(`Row ${index + 1}: ${rowErrors.join('; ')}`);
        } else {
          rows.push({ stu_num: stuNum, exemption_percentage: percentage, comment, term, sheet_row: index + 1 });
        }
      }

      if (validationErrors.length) {
        return res.status(400).json({
          message: `The Google Sheet contains invalid rows. No exemptions were applied. ${validationErrors.slice(0, 10).join(' ')}`,
          invalid_rows: validationErrors.length,
        });
      }
      if (!rows.length) {
        return res.status(400).json({ message: 'No exemption rows found below the header row.' });
      }

      const studentIds = [...new Set(rows.map(row => row.stu_num))];
      const terms = [...new Set(rows.map(row => row.term))];
      const attendanceRows = await SportsAttendance.findAll({
        where: { stu_num: { [Op.in]: studentIds }, term: { [Op.in]: terms } },
        raw: true,
      });
      const droppedRows = await SportsRegisteredStudents.findAll({
        where: {
          stu_num: { [Op.in]: studentIds },
          add_drop_date: { [Op.like]: '%DROPPED%' },
        },
        attributes: ['stu_num', 'sports_course', 'term'],
        raw: true,
      });
      const loadedRows = await SportsLoadedAttendance.findAll({
        where: { stu_num: { [Op.in]: studentIds }, is_active: true },
        attributes: ['stu_num', 'sports_course', 'term'],
        raw: true,
      });
      const droppedKeys = new Set(droppedRows.map(item => exemptionKey(item.stu_num, item.sports_course, item.term)));
      const loadedKeys = new Set(loadedRows.map(item => exemptionKey(item.stu_num, item.sports_course, item.term)));
      const mcRows = await SportsMasterClassAttendanceBoost.findAll({
        where: {
          stu_num: { [Op.in]: studentIds },
          term: { [Op.in]: terms },
          attended: true,
        },
        raw: true,
      });
      const mcBoostMap = mcRows.reduce((map, item) => {
        const key = exemptionKey(item.stu_num, item.boosted_sport_course, item.term);
        map[key] = (map[key] || 0) + parseFloat(item.boost_percentage || 10);
        return map;
      }, {});
      const grouped = new Map();
      attendanceRows.forEach(item => {
        const term = parseSportsTerm(item.term);
        if (!term) return;
        const droppedKey = exemptionKey(item.stu_num, item.sports_course, term);
        if (droppedKeys.has(droppedKey) && !loadedKeys.has(droppedKey)) return;
        const key = exemptionKey(item.stu_num, item.sports_course, term);
        if (!grouped.has(key)) {
          grouped.set(key, {
            stu_num: String(item.stu_num || '').trim(),
            student_name: item.student_name,
            sports_course: item.sports_course,
            coach_name: item.coach_name,
            term,
            total_sessions: 0,
            present_sessions: 0,
            recorded_grade: item.grade,
          });
        }
        const group = grouped.get(key);
        group.total_sessions += 1;
        if (item.attendance === 'P') group.present_sessions += 1;
        if (item.grade === 'U') group.recorded_grade = 'U';
      });

      const studentTermRows = new Map();
      for (const group of grouped.values()) {
        const basePercentage = group.total_sessions
          ? Math.round((group.present_sessions / group.total_sessions) * 100)
          : 0;
        const courseKey = exemptionKey(group.stu_num, group.sports_course, group.term);
        const naturalPercentage = Math.min(100, Math.round(basePercentage + (mcBoostMap[courseKey] || 0)));
        if (naturalPercentage >= 75 && group.recorded_grade !== 'U') continue;
        const key = `${group.stu_num}_${group.term}`;
        if (!studentTermRows.has(key)) studentTermRows.set(key, []);
        studentTermRows.get(key).push(group);
      }

      const unmatched = [];
      const exemptionRecords = [];
      for (const row of rows) {
        const matches = studentTermRows.get(`${row.stu_num}_${row.term}`) || [];
        if (!matches.length) {
          unmatched.push({ student_id: row.stu_num, term: row.term, sheet_row: row.sheet_row });
          continue;
        }
        for (const student of matches) {
          const basePercentage = student.total_sessions
            ? (student.present_sessions / student.total_sessions) * 100
            : 100;
          const key = exemptionKey(student.stu_num, student.sports_course, student.term);
          exemptionRecords.push(
            buildSpecialExemptionRecord(
              student,
              row.exemption_percentage,
              row.comment,
              req.user,
              basePercentage,
              mcBoostMap[key] || 0
            )
          );
        }
      }

      await persistSpecialExemptionBatch(exemptionRecords);
      const appliedResults = exemptionRecords.map(record => record.result);
      return res.json({
        success: true,
        message: `Applied Google Sheet exemptions to ${appliedResults.length} student-course record(s).`,
        sheet_rows: rows.length,
        applied: appliedResults.length,
        unmatched,
        data: appliedResults,
      });
    } catch (error) {
      console.error('Error importing Sports Special Exemptions from Google Sheet:', error);
      res.status(error.statusCode || 500).json({
        message: 'Error importing Sports Special Exemptions from Google Sheet',
        error: error.message,
      });
    }
  },

  // ─── Special Exemptions: Revert ─────────────────────────────────────────────
  async revertSpecialExemption(req, res) {
    try {
      const user = req.user;
      if (!ALLOWED_EXEMPTION_ROLES.includes(user.role)) {
        return res.status(403).json({
          message: 'Only Sports Director / SportsSuperAdmin and Admin can revert special exemptions.',
        });
      }

      let { id, stu_num, sports_course, term, students = [], reason = '' } = req.body;

      if ((!students || students.length === 0) && (id || (stu_num && sports_course))) {
        students = [{ id, stu_num, sports_course, term }];
      }

      if (!Array.isArray(students) || students.length === 0) {
        return res.status(400).json({ message: 'No students specified for exemption reversion.' });
      }
      if (students.some(item =>
        !item.id && (!item.stu_num || !item.sports_course || !parseSportsTerm(item.term))
      )) {
        return res.status(400).json({
          message: 'Each exemption to revert must be identified by ID or by student ID, sports course, and valid term.',
        });
      }

      const revertedResults = [];

      for (const item of students) {
        let exemption = null;
        if (item.id) {
          exemption = await SportsSpecialExemption.findByPk(item.id);
        } else if (item.stu_num && item.sports_course) {
          const whereClause = {
            stu_num: item.stu_num,
            sports_course: item.sports_course,
            term: parseSportsTerm(item.term),
            is_active: true,
          };
          exemption = await SportsSpecialExemption.findOne({ where: whereClause });
        }

        if (!exemption || !exemption.is_active) continue;

        await exemption.update({
          is_active: false,
          reverted_by_user_id: user.userId || user.id || 0,
          reverted_by_username: user.username || user.employeeName || 'Sports Director',
          reverted_by_role: user.role || 'SportsSuperAdmin',
          reverted_at: new Date(),
        });

        // Recompute natural grade
        const attWhere = {
          stu_num: exemption.stu_num,
          sports_course: exemption.sports_course,
          term: parseSportsTerm(exemption.term),
        };

        const attRows = await SportsAttendance.findAll({
          where: attWhere,
          raw: true,
        });
        const total = attRows.length;
        const present = attRows.filter(r => r.attendance === 'P').length;
        const basePct = total > 0 ? (present / total) * 100 : 0;

        const mcRows = await SportsMasterClassAttendanceBoost.findAll({
          where: {
            stu_num: exemption.stu_num,
            boosted_sport_course: exemption.sports_course,
            term: attWhere.term,
            attended: true,
          },
          raw: true,
        });
        const mcBoost = mcRows.reduce((sum, b) => sum + parseFloat(b.boost_percentage || 10), 0);

        const naturalGrade = Math.min(100, Math.round(Math.round(basePct) + mcBoost)) >= 75 ? 'S' : 'U';

        // Check active grade override
        const activeGradeOverride = await SportsGradeOverride.findOne({
          where: {
            stu_num: exemption.stu_num,
            sports_course: exemption.sports_course,
            term: attWhere.term,
            is_active: true,
          },
          raw: true,
        });
        const finalGrade = activeGradeOverride ? activeGradeOverride.new_grade : naturalGrade;

        await SportsAttendance.update(
          { grade: finalGrade },
          { where: attWhere }
        );

        await redisClient.del(`sportsAttendanceStudent:${exemption.stu_num}`);
        revertedResults.push({ stu_num: exemption.stu_num, sports_course: exemption.sports_course, restored_grade: finalGrade });
      }

      await redisClient.del('sportsAttendanceAll');

      if (revertedResults.length === 0) {
        return res.status(404).json({ message: 'No active exemption found to revert.' });
      }

      res.json({
        success: true,
        message: `Successfully reverted special exemption for ${revertedResults.length} student course(s). Reverted to original calculated attendance and grade.`,
        count: revertedResults.length,
        data: revertedResults,
      });
    } catch (error) {
      console.error('Error in revertSpecialExemption:', error);
      res.status(500).json({ message: 'Error reverting special exemption', error: error.message });
    }
  },

  // ─── Special Exemptions: Audit Logs ─────────────────────────────────────────
  async getSpecialExemptionLogs(req, res) {
    try {
      const {
        page = 1,
        limit = 50,
        search = '',
        sports_course = '',
        term = '',
        status = '',
      } = req.query;

      const offset = (parseInt(page) - 1) * parseInt(limit);
      const where = {};

      if (search) {
        where[Op.or] = [
          { stu_num: { [Op.iLike]: `%${search}%` } },
          { student_name: { [Op.iLike]: `%${search}%` } },
          { exempted_by_username: { [Op.iLike]: `%${search}%` } },
          { comment: { [Op.iLike]: `%${search}%` } },
          { coach_name: { [Op.iLike]: `%${search}%` } },
        ];
      }

      if (sports_course) {
        where.sports_course = sports_course;
      }

      if (term) {
        const selectedTerm = parseSportsTerm(term);
        if (!selectedTerm) {
          return res.status(400).json({ message: 'Term must be a positive whole number.' });
        }
        where.term = selectedTerm;
      }

      if (status === 'active') {
        where.is_active = true;
      } else if (status === 'reverted') {
        where.is_active = false;
      }

      const { count, rows } = await SportsSpecialExemption.findAndCountAll({
        where,
        order: [['created_at', 'DESC']],
        limit: parseInt(limit),
        offset,
        raw: true,
      });
      const termRows = await SportsSpecialExemption.findAll({
        attributes: [[fn('DISTINCT', col('term')), 'term']],
        order: [[col('term'), 'ASC']],
        raw: true,
      });

      res.json({
        data: rows,
        total: count,
        page: parseInt(page),
        pages: Math.ceil(count / parseInt(limit)),
        available_terms: termRows.map(row => Number(row.term)).filter(Number.isFinite),
      });
    } catch (error) {
      console.error('Error fetching special exemption logs:', error);
      res.status(500).json({ message: 'Error fetching special exemption logs', error: error.message });
    }
  },
};

module.exports = sportsAttendanceController;