// server/controllers/sportsAttendanceController.js
const { Op, fn, col, Sequelize } = require('sequelize');
const SportsAttendance = require('../models/SportsAttendance');
const SportsRegisteredStudents = require('../models/SportsRegisteredStudents');
const redis = require('redis');
require('dotenv').config();
const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});
redisClient.connect();
const getCurrentISTDate = () => {
  const formatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' });
  return formatter.format(new Date());
};
function parseDate(dateStr) {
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
// Helper: Build attendance summary for a student-sport combo
function buildSummary(attendances) {
  const total = attendances.length;
  const present = attendances.filter(a => a.attendance === 'P').length;
  const absent = total - present;
  const percentage = total > 0 ? Math.round((present / total) * 100) : 0;
  return { total, present, absent, percentage };
}
// Helper: Group attendances for calendar (by sport, dates with status)
function groupForCalendar(attendances, registrations, currentDateStr) {
  const currentDate = parseDate(currentDateStr);
  const sportKeys = new Set();
  attendances.forEach(att => sportKeys.add(att.sports_course));
  registrations.forEach(reg => sportKeys.add(reg.sports_course));
  const events = {};
  registrations.forEach(reg => {
    const sportKey = reg.sports_course;
    if (reg.add_drop_date && reg.add_drop_date.trim()) {
      const [datePart, status] = reg.add_drop_date.split(' - ');
      if (!events[sportKey]) events[sportKey] = [];
      events[sportKey].push({ dateStr: datePart, date: parseDate(datePart), status });
    }
  });
  const grouped = [];
  for (const sportKey of sportKeys) {
    const parsed = parseSportsCourse(sportKey);
    const baseTitle = parsed.sport_name ? `${parsed.sport_name} (${parsed.course_code || ''})` : sportKey;
    let sportEvents = events[sportKey] || [];
    sportEvents.sort((a, b) => a.date - b.date);
    const periods = [];
    let start = null;
    for (const ev of sportEvents) {
      if (ev.status === 'ENROLLED') {
        if (start === null) {
          start = ev.dateStr;
        }
      } else if (ev.status === 'DROPPED') {
        if (start !== null) {
          periods.push({ start, end: ev.dateStr });
          start = null;
        }
      }
    }
    if (start !== null) {
      periods.push({ start, end: null });
    }
    if (periods.length === 0) {
      periods.push({ start: null, end: null });
    }
    for (const period of periods) {
      const isDropped = period.end !== null;
      const periodLabel = isDropped ? 'DROPPED' : 'ENROLLED';
      const color = isDropped ? '#DD6B20' : '#319795';
      const title = `${baseTitle} (${periodLabel})`;
      const dates = {};
      attendances
        .filter(att => att.sports_course === sportKey)
        .forEach(att => {
          const dateKey = att.punchdate;
          const attDate = parseDate(dateKey);
          const afterStart = period.start === null || attDate >= parseDate(period.start);
          const beforeEnd = period.end === null || attDate <= parseDate(period.end);
          if (afterStart && beforeEnd) {
            let attendanceStatus = att.attendance;
            if (attDate > currentDate) {
              attendanceStatus = 'F';
            }
            dates[dateKey] = {
              date: dateKey,
              weekday: att.weekday,
              attendance: attendanceStatus,
              punchtime: att.punchtime,
            };
          }
        });
      if (period.start !== null) {
        const startDate = parseDate(period.start);
        if (startDate <= currentDate) {
          const dateKey = period.start;
          const weekday = new Date(startDate).toLocaleDateString('en-US', { weekday: 'short' });
          dates[dateKey] = {
            date: dateKey,
            weekday,
            attendance: 'ENROLLED',
            punchtime: null,
          };
        }
      }
      if (period.end !== null) {
        const endDate = parseDate(period.end);
        if (endDate <= currentDate) {
          const dateKey = period.end;
          const weekday = new Date(endDate).toLocaleDateString('en-US', { weekday: 'short' });
          dates[dateKey] = {
            date: dateKey,
            weekday,
            attendance: 'DROPPED',
            punchtime: null,
          };
        }
      }
      grouped.push({
        title,
        color,
        dates,
      });
    }
  }
  return grouped;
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
  const effectiveSortField = sortField || 'stu_num';
  const effectiveSortDir = sortDir || 'ASC';
  let orderByField = effectiveSortField;
  if (effectiveSortField === 'sports_courses') {
    orderByField = 'MIN(sports_course)';
  }
  const orderBy = `${orderByField} ${effectiveSortDir}`;
  // Raw query for unique students with aggregates
  const rawQuery = `
    SELECT
      stu_num,
      student_name,
      JSON_AGG(
        JSON_BUILD_OBJECT(
          'sports_course', sports_course,
          'coach_name', coach_name,
          'term', term
        )
      ) AS course_summaries
    FROM (
      SELECT DISTINCT stu_num, student_name, sports_course, coach_name, term
      FROM app.sports_attendance sa
      ${whereClause}
    ) sa
    GROUP BY stu_num, student_name
    ORDER BY ${orderBy}
    LIMIT ${limit} OFFSET ${offset}
  `;
  const students = await SportsAttendance.sequelize.query(rawQuery, { type: Sequelize.QueryTypes.SELECT });
  // Count total
  const countQuery = `
    SELECT COUNT(DISTINCT stu_num) as total
    FROM app.sports_attendance sa
    ${whereClause}
  `;
  const [{ total }] = await SportsAttendance.sequelize.query(countQuery, { type: Sequelize.QueryTypes.SELECT });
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
      return {
        ...s,
        course_summaries: parsedSummaries,
      };
    }).filter(s => s.course_summaries && s.course_summaries.length > 0),
    total: parseInt(total || 0),
    page: parseInt(page),
    pages: Math.ceil(parseInt(total || 0) / limit),
  };
}
// Get unique values for a column
async function getUniqueValues(column, search = '') {
  let actualColumn = column;
  if (column === 'sports_courses') {
    actualColumn = 'sports_course';
  }
  const allowedColumns = ['sports_course', 'term'];
  if (!allowedColumns.includes(actualColumn)) {
    throw new Error('Invalid column');
  }
  const where = { [actualColumn]: { [Op.not]: null } };
  if (search) {
    where[actualColumn][Op.iLike] = `%${search}%`;
  }
  const values = await SportsAttendance.findAll({
    attributes: [[fn('DISTINCT', col(actualColumn)), actualColumn]],
    where,
    order: [[actualColumn, 'ASC']],
    raw: true,
  });
  const unique = values.map(v => v[actualColumn]).filter(val => val !== '');
  return unique;
}
// Get detailed calendar data for a student
async function getStudentCalendar(stuNum) {
  const attendances = await SportsAttendance.findAll({
    where: { stu_num: stuNum },
    raw: true,
  });
  if (attendances.length === 0) return { calendar: [], summary: {} };
  // Fetch all registrations for this student
  const registrations = await SportsRegisteredStudents.findAll({
    where: { stu_num: stuNum },
    raw: true,
  });
  // Determine sport keys
  const sportKeys = new Set();
  attendances.forEach(att => sportKeys.add(att.sports_course));
  registrations.forEach(reg => sportKeys.add(reg.sports_course));
  // Build events per sport
  const events = {};
  registrations.forEach(reg => {
    const sportKey = reg.sports_course;
    if (reg.add_drop_date && reg.add_drop_date.trim()) {
      const [datePart, status] = reg.add_drop_date.split(' - ');
      if (!events[sportKey]) events[sportKey] = [];
      events[sportKey].push({ dateStr: datePart, date: parseDate(datePart), status });
    }
  });
  // Compute summary
  const currentDateStr = getCurrentISTDate();
  const currentDate = parseDate(currentDateStr);
  let totalPresent = 0;
  let totalSessions = 0;
  for (const sportKey of sportKeys) {
    let sportEvents = events[sportKey] || [];
    sportEvents.sort((a, b) => a.date - b.date);
    const periods = [];
    let start = null;
    for (const ev of sportEvents) {
      if (ev.status === 'ENROLLED') {
        if (start === null) {
          start = ev.dateStr;
        }
      } else if (ev.status === 'DROPPED') {
        if (start !== null) {
          periods.push({ start, end: ev.dateStr });
          start = null;
        }
      }
    }
    if (start !== null) {
      periods.push({ start, end: null });
    }
    if (periods.length === 0) {
      periods.push({ start: null, end: null });
    }
    const courseAttendances = attendances.filter(att => att.sports_course === sportKey);
    for (const period of periods) {
      const validPastAttendances = courseAttendances.filter(att => {
        const attDate = parseDate(att.punchdate);
        if (attDate > currentDate) return false;
        const afterStart = period.start === null || attDate >= parseDate(period.start);
        const beforeEnd = period.end === null || attDate <= parseDate(period.end);
        return afterStart && beforeEnd;
      });
      const presents = validPastAttendances.filter(a => a.attendance === 'P').length;
      const totalForPeriod = validPastAttendances.length;
      totalPresent += presents;
      totalSessions += totalForPeriod;
    }
  }
  const percentage = totalSessions > 0 ? Math.round((totalPresent / totalSessions) * 100) : 0;
  const summary = {
    total: totalSessions,
    present: totalPresent,
    absent: totalSessions - totalPresent,
    percentage,
  };
  const calendarGroups = groupForCalendar(attendances, registrations, currentDateStr);
  return {
    stu_num: stuNum,
    student_name: attendances[0].student_name,
    calendar: calendarGroups,
    summary: summary,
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
      const search = req.query.search || '';
      const uniqueValues = await getUniqueValues(column, search);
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
      // return res.json(JSON.parse(cached));
      // }
      const details = await getStudentCalendar(stu_num);
      await redisClient.setEx(`sportsAttendanceStudent:${stu_num}`, 300, JSON.stringify(details)); // 5 min
      res.json(details);
    } catch (error) {
      console.error('Error in getStudentDetails:', error);
      res.status(500).json({ message: 'Error fetching student details', error: error.message });
    }
  },
};
module.exports = sportsAttendanceController;