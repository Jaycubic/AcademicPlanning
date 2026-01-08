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
// Helper: Group attendances for calendar (by registration record)
function groupForCalendar(attendances, registrations) {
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
      endDate = parseDate(dateStr);
    } else if (status === 'ENROLLED') {
      label = ' (Enrolled)';
      startDate = parseDate(dateStr);
    }

    title += label;

    return {
      id: reg.id || `${reg.sports_course}_${Math.random()}`,
      sports_course: reg.sports_course,
      title: title,
      color: `hsl(${Math.random() * 360}, 70%, 50%)`,
      dates: {},
      startDate,
      endDate,
      status, // 'DROPPED', 'ENROLLED', or undefined
      eventDateStr: dateStr
    };
  });

  // 2. Distribute Attendances to Groups
  attendances.forEach(att => {
    const attDate = parseDate(att.punchdate);

    // Find matching groups for this course
    const candidates = groups.filter(g => g.sports_course === att.sports_course);

    // Distribute attendance to valid groups
    let assigned = false;
    for (const group of candidates) {
      // Check date window
      let valid = true;
      if (group.endDate && attDate > group.endDate) valid = false;
      if (group.startDate && attDate < group.startDate) valid = false;

      if (valid) {
        let attendanceStatus = att.attendance;
        let color;
        if (attDate > currentDate) {
          attendanceStatus = 'F';
          color = '#95A5A6';
        } else {
          color = attendanceStatus === 'P' ? '#2ECC71' : '#95A5A6';
        }

        group.dates[att.punchdate] = {
          date: att.punchdate,
          weekday: att.weekday,
          attendance: attendanceStatus,
          punchtime: att.punchtime,
          color: color,
        };
        assigned = true;
        break; // Assign to first valid group
      }
    }
  });

  // 3. Add Event Badges (Enrolled/Dropped)
  groups.forEach(group => {
    if (group.eventDateStr && group.status) {
      const dateKey = group.eventDateStr;
      const [d, m, y] = dateKey.split('-').map(Number);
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
  const calendarGroups = groupForCalendar(attendances, registrations);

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

  async exportSportsAttendance(req, res) {
    try {
      const ExcelJS = require('exceljs');
      const filters = req.query; // Reuse existing filters logic

      // Get all filtered students without pagination limits
      // We need to modify getFilteredStudents to accept 'unlimited' or handle large limits
      // For now, we'll pass a very large limit to get filtered results
      const exportFilters = { ...filters, limit: 1000000, page: 1 };
      const { data: students } = await getFilteredStudents(exportFilters);

      const workbook = new ExcelJS.Workbook();
      const worksheet = workbook.addWorksheet('Sports Attendance');

      // Define Columns
      worksheet.columns = [
        { header: 'Student Name', key: 'student_name', width: 30 },
        { header: 'Student Number', key: 'stu_num', width: 15 },
        { header: 'Sports Course', key: 'sports_course', width: 40 },
        { header: 'Coach Name', key: 'coach_name', width: 25 },
        { header: 'Term', key: 'term', width: 15 },
        { header: 'Total Sessions', key: 'total', width: 15 },
        { header: 'Present', key: 'present', width: 10 },
        { header: 'Absent', key: 'absent', width: 10 },
        { header: 'Percentage', key: 'percentage', width: 15 },
      ];

      // Style headers
      worksheet.getRow(1).font = { bold: true };
      worksheet.getRow(1).fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFE0E0E0' }
      };

      // Add Data
      for (const student of students) {
        // We get detailed calendar/summary for each student to ensure accuracy (or we could rely on existing data if sufficient)
        // getFilteredStudents returns course_summaries but not the full calculation logic found in getStudentCalendar
        // For the export to match the "database" and "dashboard" logic specifically for attendance stats:

        // Option 1: Iterate and call getStudentCalendar for each. This is accurate but slow (N+1 queries).
        // Option 2: Use the summary data if available, or calculate it in bulk.
        // getFilteredStudents currently returns `course_summaries` which is just a list of courses, not attendance stats.
        // We need the stats.

        // Given performance, let's call getStudentCalendar for each student. 
        // NOTE: For thousands of students, this might be slow. 
        // Ideally, we'd write a bulk query, but for now we follow the "Master Excel export function" request.

        const details = await getStudentCalendar(student.stu_num);

        // If student has multiple sports, they might have a combined summary or we might want to list rows.
        // The dashboard shows a combined summary percentage, but the export usually wants details.
        // Let's assume one row per student per course if possible, or just one row per student if summary is aggregate.
        // The current dashboard shows Filtered Students -> then you click to see details.

        // However, `getFilteredStudents` DOES NOT return attendance counts. 
        // `getStudentCalendar` returns a `summary` object { total, present, absent, percentage }.
        // Let's use that global summary for the student line.

        // If we want detailed breakdown per course, `getStudentCalendar` has `calendar` array which groups by sport.
        // Let's create a row for each sport the student is taking, to be most useful.

        if (details.calendar && details.calendar.length > 0) {
          for (const group of details.calendar) {
            // We need to calculate summary for THIS specific group/sport if not already available.
            // `group.dates` has the data.
            const dates = Object.values(group.dates);
            const currentDateStr = getCurrentISTDate();
            const currentDate = new Date(currentDateStr);

            // Filter dates for past
            // Note: This logic duplicates `getStudentCalendar` slightly but operates on the already fetched structure
            // Actually `group` doesn't have a pre-calculated summary.
            // Let's compute it quickly from the dates object.

            let present = 0;
            let total = 0;

            // We need to respect enrollment dates logic which is already baked into `group.dates` assignment?
            // Actually `groupForCalendar` assigns attendance to groups.

            dates.forEach(d => {
              const dDate = parseDate(d.date);
              if (dDate <= currentDate) {
                total++;
                if (d.attendance === 'P') present++;
              }
            });

            const absent = total - present;
            const percentage = total > 0 ? Math.round((present / total) * 100) : 0;

            // Extract coach/term from the course string or finding it in student.course_summaries
            // student.course_summaries is an array of {sports_course, coach_name, term}
            const courseInfo = student.course_summaries.find(c => c.sports_course === group.sports_course) || {};

            worksheet.addRow({
              student_name: student.student_name,
              stu_num: student.stu_num,
              sports_course: group.sports_course,
              coach_name: courseInfo.coach_name || '',
              term: courseInfo.term || '',
              total: total,
              present: present,
              absent: absent,
              percentage: `${percentage}%`
            });
          }
        } else {
          // No attendance data found? Just list student info
          worksheet.addRow({
            student_name: student.student_name,
            stu_num: student.stu_num,
            sports_course: 'No Records',
            coach_name: '',
            term: '',
            total: 0,
            present: 0,
            absent: 0,
            percentage: '0%'
          });
        }
      }

      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', 'attachment; filename=Sports_Attendance.xlsx');

      await workbook.xlsx.write(res);
      res.end();

    } catch (error) {
      console.error('Error exporting sports attendance:', error);
      res.status(500).json({ message: 'Error exporting data', error: error.message });
    }
  },
};

module.exports = sportsAttendanceController;