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
    search = '', // stu_num, student_name, sports_course
    sports_courses = '',
    terms = '',
    sortField = 'stu_num',
    sortDir = 'ASC',
  } = filters;

  const offset = (page - 1) * limit;

  // Build where clause as string
  let whereClause = '';
  let conditions = [];

  if (search) {
    conditions.push(`(sa.stu_num ILIKE '%${search}%' OR sa.student_name ILIKE '%${search}%' OR sa.sports_course ILIKE '%${search}%')`);
  }

  if (sports_courses) {
    const courses = sports_courses.split(',').map(c => `'${c.trim()}'`).join(',');
    conditions.push(`sa.sports_course IN (${courses})`);
  }

  if (terms) {
    const ts = terms.split(',').map(t => `'${t.trim()}'`).join(',');
    conditions.push(`term IN (${ts})`);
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
          'term', term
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
      };
    }).filter(s => s.course_summaries && s.course_summaries.length > 0),
    total: parseInt(total || 0),
    page: parseInt(page),
    pages: Math.ceil(parseInt(total || 0) / limit),
  };
}

// Get unique values for a column
async function getUniqueValues(column, search = '') {
  const allowedColumns = ['sports_course', 'term'];
  if (!allowedColumns.includes(column)) {
    throw new Error('Invalid column');
  }

  const where = { [column]: { [Op.not]: null } };
  if (search) {
    where[column][Op.iLike] = `%${search}%`;
  }

  const values = await SportsAttendance.findAll({
    attributes: [[fn('DISTINCT', col(column)), column]],
    where,
    order: [[column, 'ASC']],
    raw: true,
  });

  const unique = values.map(v => v[column]).filter(val => val !== '');

  return unique;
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