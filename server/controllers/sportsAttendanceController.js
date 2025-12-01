// server/controllers/sportsAttendanceController.js
const { Op, fn, col, Sequelize } = require('sequelize');
const SportsAttendance = require('../models/SportsAttendance');
const redis = require('redis');
require('dotenv').config();

const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});
redisClient.connect();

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
function groupForCalendar(attendances) {
  const grouped = {};
  attendances.forEach(att => {
    const parsed = parseSportsCourse(att.sports_course);
    const sportKey = parsed.sport_name;
    if (!grouped[sportKey]) {
      grouped[sportKey] = {
        title: sportKey,
        color: `hsl(${Math.random() * 360}, 70%, 50%)`, // Random color for border
        dates: {},
      };
    }
    const dateKey = att.punchdate;
    grouped[sportKey].dates[dateKey] = {
      date: dateKey,
      weekday: att.weekday,
      attendance: att.attendance,
      punchtime: att.punchtime,
      color: att.attendance === 'P' ? '#28a745' : '#6c757d', // Green/Grey
    };
  });
  return Object.values(grouped);
}

// Main: Get paginated unique students with summaries, filtered
async function getFilteredStudents(filters = {}) {
  const {
    page = 1,
    limit = 50,
    search = '', // course_code or sport_name
    academic_year = '',
    section = '',
    course_codes = '',
    sections = '',
    academic_years = '',
    sport_names = '',
    sortField = 'stu_num',
    sortDir = 'ASC',
  } = filters;

  const offset = (page - 1) * limit;

  // Build where clause as string
  let whereClause = '';
  let conditions = [];

  if (search) {
    conditions.push(`(REGEXP_REPLACE(sports_course, E'^(.*?)\\\\-(.*?)\\\\-(.*?)\\\\-(.*)$', '\\\\1', 'g') ILIKE '%${search}%' OR REGEXP_REPLACE(sports_course, E'^(.*?)\\\\-(.*?)\\\\-(.*?)\\\\-(.*)$', '\\\\4', 'g') ILIKE '%${search}%')`);
  }

  if (course_codes) {
    const codes = course_codes.split(',').map(c => `'${c.trim()}'`).join(',');
    conditions.push(`REGEXP_REPLACE(sports_course, E'^(.*?)\\\\-(.*?)\\\\-(.*?)\\\\-(.*)$', '\\\\1', 'g') IN (${codes})`);
  }

  if (sections) {
    const secs = sections.split(',').map(s => `'${s.trim()}'`).join(',');
    conditions.push(`REGEXP_REPLACE(sports_course, E'^(.*?)\\\\-(.*?)\\\\-(.*?)\\\\-(.*)$', '\\\\2', 'g') IN (${secs})`);
  }

  if (academic_years) {
    const years = academic_years.split(',').map(y => `'${y.trim()}'`).join(',');
    conditions.push(`REGEXP_REPLACE(sports_course, E'^(.*?)\\\\-(.*?)\\\\-(.*?)\\\\-(.*)$', '\\\\3', 'g') IN (${years})`);
  }

  if (sport_names) {
    const sports = sport_names.split(',').map(sn => `'${sn.trim()}'`).join(',');
    conditions.push(`REGEXP_REPLACE(sports_course, E'^(.*?)\\\\-(.*?)\\\\-(.*?)\\\\-(.*)$', '\\\\4', 'g') IN (${sports})`);
  }

  if (academic_year) {
    conditions.push(`REGEXP_REPLACE(sports_course, E'^(.*?)\\\\-(.*?)\\\\-(.*?)\\\\-(.*)$', '\\\\3', 'g') = '${academic_year}'`);
  }

  if (section) {
    conditions.push(`REGEXP_REPLACE(sports_course, E'^(.*?)\\\\-(.*?)\\\\-(.*?)\\\\-(.*)$', '\\\\2', 'g') = '${section}'`);
  }

  if (conditions.length > 0) {
    whereClause = `WHERE ${conditions.join(' AND ')}`;
  }

  // Raw query for unique students with aggregates
  const rawQuery = `
    SELECT 
      stu_num,
      student_name,
      JSON_AGG(
        JSON_BUILD_OBJECT(
          'sports_course', sports_course,
          'coach_name', coach_name,
          'term', term,
          'summary', (
            SELECT JSON_BUILD_OBJECT(
              'total', COUNT(*),
              'present', SUM(CASE WHEN attendance = 'P' THEN 1 ELSE 0 END),
              'absent', COUNT(*) - SUM(CASE WHEN attendance = 'P' THEN 1 ELSE 0 END),
              'percentage', ROUND((SUM(CASE WHEN attendance = 'P' THEN 1 ELSE 0 END)::numeric / GREATEST(COUNT(*), 1) * 100), 0)
            )
            FROM app.sports_attendance sa2 
            WHERE sa2.stu_num = sa.stu_num 
            AND sa2.sports_course = sa.sports_course 
            AND sa2.term = sa.term
          )
        )
      ) AS course_summaries
    FROM (
      SELECT DISTINCT stu_num, student_name, sports_course, coach_name, term
      FROM app.sports_attendance sa
      ${whereClause}
    ) sa
    GROUP BY stu_num, student_name
    ORDER BY ${sortField} ${sortDir}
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
        overall_percentage: parsedSummaries.length > 0 ? Math.round(parsedSummaries.reduce((acc, c) => acc + (c.summary?.percentage || 0), 0) / parsedSummaries.length) || 0 : 0,
      };
    }).filter(s => s.course_summaries && s.course_summaries.length > 0),
    total: parseInt(total || 0),
    page: parseInt(page),
    pages: Math.ceil(parseInt(total || 0) / limit),
  };
}

// Get unique filter options (for dropdowns/pivot)
async function getUniqueFilters(search = '') {
  const whereClause = search ? `WHERE REGEXP_REPLACE(sports_course, E'^(.*?)\\\\-(.*?)\\\\-(.*?)\\\\-(.*)$', '\\\\1', 'g') ILIKE '%${search}%' OR REGEXP_REPLACE(sports_course, E'^(.*?)\\\\-(.*?)\\\\-(.*?)\\\\-(.*)$', '\\\\4', 'g') ILIKE '%${search}%'` : '';

  const [courseCodes, sections, academicYears, sportsNames] = await Promise.all([
    SportsAttendance.sequelize.query(`
      SELECT DISTINCT REGEXP_REPLACE(sports_course, E'^(.*?)\\\\-(.*?)\\\\-(.*?)\\\\-(.*)$', '\\\\1', 'g') AS course_code
      FROM app.sports_attendance
      ${whereClause}
      WHERE sports_course IS NOT NULL
      ORDER BY course_code
    `, { type: Sequelize.QueryTypes.SELECT }),
    SportsAttendance.sequelize.query(`
      SELECT DISTINCT REGEXP_REPLACE(sports_course, E'^(.*?)\\\\-(.*?)\\\\-(.*?)\\\\-(.*)$', '\\\\2', 'g') AS section
      FROM app.sports_attendance
      ${whereClause}
      WHERE sports_course IS NOT NULL
      ORDER BY section
    `, { type: Sequelize.QueryTypes.SELECT }),
    SportsAttendance.sequelize.query(`
      SELECT DISTINCT REGEXP_REPLACE(sports_course, E'^(.*?)\\\\-(.*?)\\\\-(.*?)\\\\-(.*)$', '\\\\3', 'g') AS academic_year
      FROM app.sports_attendance
      ${whereClause}
      WHERE sports_course IS NOT NULL
      ORDER BY academic_year
    `, { type: Sequelize.QueryTypes.SELECT }),
    SportsAttendance.sequelize.query(`
      SELECT DISTINCT REGEXP_REPLACE(sports_course, E'^(.*?)\\\\-(.*?)\\\\-(.*?)\\\\-(.*)$', '\\\\4', 'g') AS sport_name
      FROM app.sports_attendance
      ${whereClause}
      WHERE sports_course IS NOT NULL
      ORDER BY sport_name
    `, { type: Sequelize.QueryTypes.SELECT }),
  ]);

  return {
    course_codes: courseCodes.map(c => c.course_code).filter(Boolean).sort(),
    sections: sections.map(s => s.section).filter(Boolean).sort(),
    academic_years: academicYears.map(a => a.academic_year).filter(Boolean).sort(),
    sport_names: sportsNames.map(s => s.sport_name).filter(Boolean).sort(),
  };
}

// Get detailed calendar data for a student
async function getStudentCalendar(stuNum) {
  const attendances = await SportsAttendance.findAll({
    where: { stu_num: stuNum },
    raw: true,
  });

  if (attendances.length === 0) return { calendar: [], summary: {} };

  const calendarGroups = groupForCalendar(attendances);
  const allAttendances = attendances; // For overall summary
  const overallSummary = buildSummary(allAttendances);

  return {
    stu_num: stuNum,
    student_name: attendances[0].student_name,
    calendar: calendarGroups,
    summary: overallSummary,
  };
}

const sportsAttendanceController = {
  async getDashboardData(req, res) {
    try {
      const filters = req.query; // All query params as filters
      const data = await getFilteredStudents(filters);

      // Cache result if no specific filters (for default dashboard)
      if (Object.keys(filters).length === 0 || (filters.page && parseInt(filters.page) === 1)) {
        await redisClient.setEx('sportsAttendanceDashboard', 300, JSON.stringify(data)); // 5 min cache
      }

      res.json(data);
    } catch (error) {
      console.error('Error in getDashboardData:', error);
      res.status(500).json({ message: 'Error fetching dashboard data', error: error.message });
    }
  },

  async getFilters(req, res) {
    try {
      const search = req.query.search || '';
      let filters = await getUniqueFilters(search);

      // Cache
      await redisClient.setEx('sportsAttendanceFilters', 600, JSON.stringify(filters)); // 10 min

      res.json(filters);
    } catch (error) {
      console.error('Error in getFilters:', error);
      res.status(500).json({ message: 'Error fetching filters', error: error.message });
    }
  },

  async getStudentDetails(req, res) {
    try {
      const { stu_num } = req.params;
      const cached = await redisClient.get(`sportsAttendanceStudent:${stu_num}`);
      if (cached) {
        return res.json(JSON.parse(cached));
      }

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