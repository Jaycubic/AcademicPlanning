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
function groupForCalendar(attendances, enrollmentDates, dropDates, hasMultipleSports) {
  const currentDateStr = getCurrentISTDate();
  const currentDate = new Date(currentDateStr);
  const grouped = {};
  attendances.forEach(att => {
    // Unique Key: sports_course (Full String)
    const sportKey = att.sports_course;
    const parsed = parseSportsCourse(att.sports_course);
    // Title: Display Name (can include code/section if needed to distinguish, defaulting to name)
    // Using full sports_course or parsed parts to ensure user sees difference
    const title = parsed.sport_name ? `${parsed.sport_name} (${parsed.course_code || ''})` : sportKey;

    if (!grouped[sportKey]) {
      grouped[sportKey] = {
        title: title,
        color: `hsl(${Math.random() * 360}, 70%, 50%)`, // Random color for border
        dates: {},
      };
    }
    const dateKey = att.punchdate;
    const [day, month, year] = dateKey.split('-').map(Number);
    const attDate = new Date(year, month - 1, day);

    // Determine if this date should be included based on enrollment/drop logic
    let includeDate = true;
    if (hasMultipleSports && (enrollmentDates[sportKey] || dropDates[sportKey])) {
      const enrolledStr = enrollmentDates[sportKey];
      const droppedStr = dropDates[sportKey];
      let enrolledD = enrolledStr ? parseDate(enrolledStr) : null;
      let droppedD = droppedStr ? parseDate(droppedStr) : null;
      if (enrolledD && attDate < enrolledD) {
        includeDate = false;
      }
      if (droppedD && attDate > droppedD) {
        includeDate = false;
      }
    }
    if (!includeDate) return;

    let attendanceStatus = att.attendance;
    let color;
    if (attDate > currentDate) {
      attendanceStatus = 'F';
      color = '#95A5A6';
    } else {
      color = attendanceStatus === 'P' ? '#2ECC71' : '#95A5A6';
    }
    grouped[sportKey].dates[dateKey] = {
      date: dateKey,
      weekday: att.weekday,
      attendance: attendanceStatus,
      punchtime: att.punchtime,
      color: color,
    };
  });

  // Add or override dates for enrollment events
  Object.keys(enrollmentDates).forEach(sportKey => {
    const parsed = parseSportsCourse(sportKey);
    const title = parsed.sport_name ? `${parsed.sport_name} (${parsed.course_code || ''})` : sportKey;

    if (!grouped[sportKey]) {
      grouped[sportKey] = {
        title: title,
        color: `hsl(${Math.random() * 360}, 70%, 50%)`, // Random color for border
        dates: {},
      };
    }
    const enrolledStr = enrollmentDates[sportKey];
    const [d, m, y] = enrolledStr.split('-').map(Number);
    const enDate = new Date(y, m - 1, d);
    if (enDate > currentDate) return;

    let includeEvent = true;
    if (hasMultipleSports && dropDates[sportKey]) {
      const droppedD = parseDate(dropDates[sportKey]);
      if (droppedD && enDate > droppedD) {
        includeEvent = false;
      }
    }
    if (!includeEvent) return;

    const weekday = enDate.toLocaleDateString('en-US', { weekday: 'short' });
    const eventColor = '#38a169';
    const dateKey = enrolledStr;
    if (!grouped[sportKey].dates[dateKey]) {
      grouped[sportKey].dates[dateKey] = {
        date: dateKey,
        weekday,
        attendance: 'ENROLLED',
        punchtime: null,
        color: eventColor,
      };
    } else {
      grouped[sportKey].dates[dateKey].attendance = 'ENROLLED';
      grouped[sportKey].dates[dateKey].color = eventColor;
      grouped[sportKey].dates[dateKey].punchtime = null; // Override punch if event
    }
  });

  // Add or override dates for drop events
  Object.keys(dropDates).forEach(sportKey => {
    const parsed = parseSportsCourse(sportKey);
    const title = parsed.sport_name ? `${parsed.sport_name} (${parsed.course_code || ''})` : sportKey;

    if (!grouped[sportKey]) {
      grouped[sportKey] = {
        title: title,
        color: `hsl(${Math.random() * 360}, 70%, 50%)`, // Random color for border
        dates: {},
      };
    }
    const droppedStr = dropDates[sportKey];
    const [d, m, y] = droppedStr.split('-').map(Number);
    const drDate = new Date(y, m - 1, d);
    if (drDate > currentDate) return;

    let includeEvent = true;
    if (hasMultipleSports && enrollmentDates[sportKey]) {
      const enrolledD = parseDate(enrollmentDates[sportKey]);
      if (enrolledD && drDate < enrolledD) {
        includeEvent = false;
      }
    }
    if (!includeEvent) return;

    const weekday = drDate.toLocaleDateString('en-US', { weekday: 'short' });
    const eventColor = '#e53e3e';
    const dateKey = droppedStr;
    if (!grouped[sportKey].dates[dateKey]) {
      grouped[sportKey].dates[dateKey] = {
        date: dateKey,
        weekday,
        attendance: 'DROPPED',
        punchtime: null,
        color: eventColor,
      };
    } else {
      grouped[sportKey].dates[dateKey].attendance = 'DROPPED';
      grouped[sportKey].dates[dateKey].color = eventColor;
      grouped[sportKey].dates[dateKey].punchtime = null; // Override punch if event
    }
  });

  // Final pass: Update titles with status labels
  Object.keys(grouped).forEach(sportKey => {
    let statusLabel = '';
    // If we have a drop date, it's dropped (unless we have a newer enrollment, but keys are usually unique or last-write-wins logic implies drop)
    // Actually, based on previous logic: active records usually don't have add_drop_date or have "ENROLLED".
    // Dropped records have "DROPPED".

    if (dropDates[sportKey]) {
      statusLabel = ' (Dropped)';
    } else if (enrollmentDates[sportKey]) {
      statusLabel = ' (Enrolled)';
    }

    if (statusLabel) {
      grouped[sportKey].title += statusLabel;
    }
  });

  return Object.values(grouped);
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

  // Determine if multiple sports based on attendances AND registrations
  const uniqueCourses = new Set();
  attendances.forEach(att => {
    uniqueCourses.add(att.sports_course);
  });
  registrations.forEach(reg => {
    uniqueCourses.add(reg.sports_course);
  });
  const hasMultipleSports = uniqueCourses.size > 1;

  // Map sports to enrollment and drop dates
  const enrollmentDates = {};
  const dropDates = {};
  registrations.forEach(reg => {
    const parsed = parseSportsCourse(reg.sports_course);
    const sportKey = reg.sports_course; // Use full unique course string
    if (reg.add_drop_date && reg.add_drop_date.trim()) {
      const [datePart, status] = reg.add_drop_date.split(' - ');
      if (status === 'ENROLLED') {
        enrollmentDates[sportKey] = datePart;
      } else if (status === 'DROPPED') {
        dropDates[sportKey] = datePart;
      }
    }
  });

  const calendarGroups = groupForCalendar(attendances, enrollmentDates, dropDates, hasMultipleSports);

  let summary;
  const currentDateStr = getCurrentISTDate();
  const currentDate = new Date(currentDateStr);
  if (!hasMultipleSports) {
    // Simple calculation for single sport
    const pastAttendances = attendances.filter(att => {
      const [day, month, year] = att.punchdate.split('-').map(Number);
      const attDate = new Date(year, month - 1, day);
      return attDate <= currentDate;
    });
    summary = buildSummary(pastAttendances);
  } else {
    // Multiple sports
    if (registrations.length === 0) {
      // Automatic assigned: simple calculation across all sports (no enrolled/dropped)
      const pastAttendances = attendances.filter(att => {
        const [day, month, year] = att.punchdate.split('-').map(Number);
        const attDate = new Date(year, month - 1, day);
        return attDate <= currentDate;
      });
      summary = buildSummary(pastAttendances);
    } else {
      // Enrolled/dropped: weighted calculation for multiple sports
      // Group attendances by sports_course
      const attendancesByCourse = {};
      attendances.forEach(att => {
        const course = att.sports_course;
        if (!attendancesByCourse[course]) attendancesByCourse[course] = [];
        attendancesByCourse[course].push(att);
      });

      let totalPresent = 0;
      let totalSessions = 0;
      registrations.forEach(reg => {
        const course = reg.sports_course;
        let startDate = null;
        let endDate = currentDate;
        if (reg.add_drop_date && reg.add_drop_date.trim()) {
          const parts = reg.add_drop_date.split(' - ');
          if (parts.length === 2) {
            const eventDateStr = parts[0];
            const status = parts[1];
            const eventDate = parseDate(eventDateStr);
            if (status === 'ENROLLED') {
              startDate = eventDate;
            } else if (status === 'DROPPED') {
              endDate = eventDate;
            }
          }
        }
        const courseAttendances = attendancesByCourse[course] || [];
        const validPastAttendances = courseAttendances.filter(att => {
          const attDate = parseDate(att.punchdate);
          const isPast = attDate <= currentDate;
          const isAfterStart = !startDate || attDate >= startDate;
          const isBeforeEnd = attDate <= endDate;
          return isPast && isAfterStart && isBeforeEnd;
        });
        const presents = validPastAttendances.filter(a => a.attendance === 'P').length;
        const totalForSport = validPastAttendances.length;
        totalPresent += presents;
        totalSessions += totalForSport;
      });

      const percentage = totalSessions > 0 ? Math.round((totalPresent / totalSessions) * 100) : 0;
      summary = {
        total: totalSessions,
        present: totalPresent,
        absent: totalSessions - totalPresent,
        percentage,
      };
    }
  }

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
};

module.exports = sportsAttendanceController;