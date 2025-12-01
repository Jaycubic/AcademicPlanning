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
    sortField = 'stu_num',
    sortDir = 'ASC',
  } = filters;

  const offset = (page - 1) * limit;

  // Build where clause
  const where = {};
  if (search) {
    // Raw SQL for ILIKE on parsed parts
    where[Op.or] = Sequelize.literal(`
      REGEXP_REPLACE(sports_course, '^(.*?)\\-(.*?)\\-(.*?)\\-(.*)$', '\\1', 'g') ILIKE '%${search}%'
      OR REGEXP_REPLACE(sports_course, '^(.*?)\\-(.*?)\\-(.*?)\\-(.*)$', '\\4', 'g') ILIKE '%${search}%'
    `);
  }
  if (academic_year) {
    where[Op.and] = where[Op.and] || [];
    where[Op.and].push(Sequelize.literal(`REGEXP_REPLACE(sports_course, '^(.*?)\\-(.*?)\\-(.*?)\\-(.*)$', '\\3', 'g') = '${academic_year}'`));
  }
  if (section) {
    where[Op.and] = where[Op.and] || [];
    where[Op.and].push(Sequelize.literal(`REGEXP_REPLACE(sports_course, '^(.*?)\\-(.*?)\\-(.*?)\\-(.*)$', '\\2', 'g') = '${section}'`));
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
              'percentage', ROUND((SUM(CASE WHEN attendance = 'P' THEN 1 ELSE 0 END)::numeric / COUNT(*) * 100), 0)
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
      ${Object.keys(where).length > 0 ? 'WHERE ' + (where[Op.or] ? where[Op.or] : '') + (where[Op.and] ? ' AND ' + where[Op.and].join(' AND ') : '') : ''}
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
    ${Object.keys(where).length > 0 ? 'WHERE ' + (where[Op.or] ? where[Op.or] : '') + (where[Op.and] ? ' AND ' + where[Op.and].join(' AND ') : '') : ''}
  `;
  const [{ total }] = await SportsAttendance.sequelize.query(countQuery, { type: Sequelize.QueryTypes.SELECT });

  return {
    data: students.map(s => ({
      ...s,
      course_summaries: JSON.parse(s.course_summaries), // Parse JSON
    })),
    total: parseInt(total),
    page: parseInt(page),
    pages: Math.ceil(parseInt(total) / limit),
  };
}

// Get unique filter options (for dropdowns/pivot)
async function getUniqueFilters() {
  const [courseCodes, sections, academicYears, sportsNames] = await Promise.all([
    SportsAttendance.findAll({
      attributes: [[fn('DISTINCT', fn('REGEXP_REPLACE', col('sports_course'), "'^(.*?)\\-(.*?)\\-(.*?)\\-(.*)$'", "'\\1'", 'g')), 'course_code']],
      where: { sports_course: { [Op.ne]: null } },
      raw: true,
    }),
    SportsAttendance.findAll({
      attributes: [[fn('DISTINCT', fn('REGEXP_REPLACE', col('sports_course'), "'^(.*?)\\-(.*?)\\-(.*?)\\-(.*)$'", "'\\2'", 'g')), 'section']],
      where: { sports_course: { [Op.ne]: null } },
      raw: true,
    }),
    SportsAttendance.findAll({
      attributes: [[fn('DISTINCT', fn('REGEXP_REPLACE', col('sports_course'), "'^(.*?)\\-(.*?)\\-(.*?)\\-(.*)$'", "'\\3'", 'g')), 'academic_year']],
      where: { sports_course: { [Op.ne]: null } },
      raw: true,
    }),
    SportsAttendance.findAll({
      attributes: [[fn('DISTINCT', fn('REGEXP_REPLACE', col('sports_course'), "'^(.*?)\\-(.*?)\\-(.*?)\\-(.*)$'", "'\\4'", 'g')), 'sport_name']],
      where: { sports_course: { [Op.ne]: null } },
      raw: true,
    }),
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
      let filters = await getUniqueFilters();

      // Apply search to all
      if (search) {
        const lowerSearch = search.toLowerCase();
        filters.course_codes = filters.course_codes.filter(c => c.toLowerCase().includes(lowerSearch));
        filters.sections = filters.sections.filter(s => s.toLowerCase().includes(lowerSearch));
        filters.academic_years = filters.academic_years.filter(a => a.toLowerCase().includes(lowerSearch));
        filters.sport_names = filters.sport_names.filter(sn => sn.toLowerCase().includes(lowerSearch));
      }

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