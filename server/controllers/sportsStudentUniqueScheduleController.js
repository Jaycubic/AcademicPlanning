// server/controllers/sportsStudentUniqueScheduleController.js
const { Op, fn, col } = require('sequelize');
const SportsStudentUniqueSchedule = require('../models/SportsStudentUniqueSchedule');
const SportsRegisteredStudents = require('../models/SportsRegisteredStudents');
require('dotenv').config();

const termKey = value => {
  if (value === null || value === undefined || value === '') return '';
  const numericTerm = Number(value);
  return Number.isFinite(numericTerm) ? String(numericTerm) : String(value).trim();
};

async function processSchedules() {
  try {
    console.log('Processing sports student unique schedules...');

    // Fetch all raw unique schedules
    const allUniqueSchedules = await SportsStudentUniqueSchedule.findAll({ raw: true });

    if (allUniqueSchedules.length === 0) {
      console.log('No data to process.');
      return [];
    }

    // Fetch all registrations once for optimization
    const allRegistrations = await SportsRegisteredStudents.findAll({ raw: true });

    // Group registrations by student and term so a student's other terms remain visible.
    const regGroups = allRegistrations.reduce((acc, r) => {
      const key = `${r.stu_num.trim()}||${termKey(r.term)}`;
      if (!acc[key]) {
        acc[key] = [];
      }
      acc[key].push(r);
      return acc;
    }, {});

    // Group unique schedules by student and term; course choice is term-specific.
    const groups = allUniqueSchedules.reduce((acc, rec) => {
      const key = `${rec.stu_num.trim()}||${termKey(rec.term)}`;
      if (!acc[key]) {
        acc[key] = [];
      }
      acc[key].push(rec);
      return acc;
    }, {});

    const processed = [];

    for (const [studentTermKey, records] of Object.entries(groups)) {
      const [stuNum] = studentTermKey.split('||');
      if (records.length === 1) {
        processed.push(records[0]);
        continue;
      }

      // Multiple records: choose the matching enrolled course for this term.
      const registrations = regGroups[studentTermKey] || [];

      // Filter enrolled (ends with ' - ENROLLED')
      const enrolledRegs = registrations.filter(r => 
        r.add_drop_date && r.add_drop_date.endsWith(' - ENROLLED')
      );

      if (enrolledRegs.length === 0) {
        // Fallback to first record
        processed.push(records[0]);
        console.log(`No enrolled found for ${stuNum}, using fallback.`);
        continue;
      }

      // Parse dates and find latest
      const withParsedDates = enrolledRegs.map(r => {
        const datePart = r.add_drop_date.split(' - ')[0]; // e.g., '02-12-2025'
        const [day, month, year] = datePart.split('-');
        const parsedDate = new Date(`${year}-${month}-${day}`);
        return {
          ...r,
          parsedDate,
          sports_course: r.sports_course,
        };
      });

      const latestEnrolled = withParsedDates.reduce((latest, current) => 
        current.parsedDate > latest.parsedDate ? current : latest
      );

      const enrolledCourse = latestEnrolled.sports_course;

      // Find matching record in unique schedules
      const selected = records.find(r => r.sports_course === enrolledCourse);

      if (selected) {
        processed.push(selected);
        console.log(`Selected enrolled course ${enrolledCourse} for ${stuNum}.`);
      } else {
        // Fallback
        processed.push(records[0]);
        console.log(`No matching schedule for enrolled course ${enrolledCourse} for ${stuNum}, using fallback.`);
      }
    }

    // Sort by student, then term.
    processed.sort((a, b) =>
      a.stu_num.localeCompare(b.stu_num) || Number(a.term || 0) - Number(b.term || 0)
    );

    console.log('Processed data:', { count: processed.length });
    return processed;
  } catch (error) {
    console.error('Error in processSchedules:', error);
    throw error;
  }
}

const sportsStudentUniqueScheduleController = {
  async getAll(req, res) {
    try {
      const page = parseInt(req.query.page) || 1;
      const limit = parseInt(req.query.limit) || 50;
      const offset = (page - 1) * limit;
      const search = req.query.search || '';
      const sportsCourseFilter = req.query.sports_course || '';
      const sortField = req.query.sortField || 'stu_num';
      const sortDir = req.query.sortDir || 'ASC';

      // Process fresh data real-time (applies smart logic for duplicates)
      let data = await processSchedules();

      // Apply sports_course filter
      if (sportsCourseFilter) {
        const lowerFilter = sportsCourseFilter.toLowerCase();
        data = data.filter(item => 
          item.sports_course && item.sports_course.toLowerCase().includes(lowerFilter)
        );
      }

      // Apply global search on stu_num and student_name
      if (search) {
        const lowerSearch = search.toLowerCase();
        data = data.filter(item => 
          (item.stu_num || '').toLowerCase().includes(lowerSearch) ||
          (item.student_name || '').toLowerCase().includes(lowerSearch)
        );
      }

      // Sort
      data.sort((a, b) => {
        const valA = a[sortField] || '';
        const valB = b[sortField] || '';
        if (sortDir === 'DESC') {
          return valB.localeCompare(valA);
        }
        return valA.localeCompare(valB);
      });

      const total = data.length;
      const paginatedData = data.slice(offset, offset + limit);
      const pages = Math.ceil(total / limit);

      res.json({
        data: paginatedData,
        total,
        page,
        pages,
      });
    } catch (error) {
      console.error('Error fetching sports student unique schedules:', error);
      res.status(500).json({ message: 'Error fetching sports student unique schedules', error: error.message });
    }
  },

  async getUniqueSportsCourses(req, res) {
    try {
      const search = req.query.search || '';

      const where = {};
      if (search) {
        where.sports_course = { [Op.iLike]: `%${search}%` };
      }

      const values = await SportsStudentUniqueSchedule.findAll({
        attributes: [[fn('DISTINCT', col('sports_course')), 'sports_course']],
        where,
        order: [['sports_course', 'ASC']],
        raw: true,
      });

      const unique = values
        .map(v => v.sports_course)
        .filter(val => val && val !== '' && val !== null)
        .sort();

      res.json(unique);
    } catch (error) {
      console.error('Error fetching unique sports courses:', error);
      res.status(500).json({ message: 'Error fetching unique sports courses', error: error.message });
    }
  },
};

module.exports = sportsStudentUniqueScheduleController;