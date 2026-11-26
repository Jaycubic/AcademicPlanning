const { Op, fn, col } = require('sequelize');
const SportsStudentUniqueSchedule = require('../../../models/SportsStudentUniqueSchedule');
const SportsRegisteredStudents = require('../../../models/SportsRegisteredStudents');
const SportsClassCancellation = require('../../../models/SportsClassCancellation');
const { rebuildAttendanceForStudent } = require('../../../service/generateSportsAttendance');
const redisClient = require('../../../utils/redisClient');
require('dotenv').config();

function normalizeDates(dateInput) {
  if (!dateInput) return { isoDate: null, ddmmyyyy: null };
  const str = String(dateInput).trim();
  if (str.includes('-')) {
    const parts = str.split('-');
    if (parts[0].length === 4) {
      // YYYY-MM-DD
      const [y, m, d] = parts;
      return {
        isoDate: `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`,
        ddmmyyyy: `${d.padStart(2, '0')}-${m.padStart(2, '0')}-${y}`,
      };
    } else {
      // DD-MM-YYYY
      const [d, m, y] = parts;
      return {
        isoDate: `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`,
        ddmmyyyy: `${d.padStart(2, '0')}-${m.padStart(2, '0')}-${y}`,
      };
    }
  }
  return { isoDate: str, ddmmyyyy: str };
}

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
      const termFilter = termKey(req.query.term);
      const coachNameFilter = String(req.query.coach_name || '').trim().toLocaleLowerCase();
      const sortField = req.query.sortField || 'stu_num';
      const sortDir = req.query.sortDir || 'ASC';

      // Process fresh data real-time (applies smart logic for duplicates)
      let data = await processSchedules();
      const terms = [...new Set(data.map(item => termKey(item.term)).filter(Boolean))]
        .sort((a, b) => Number(a) - Number(b));
      const coaches = [...new Set(data.map(item => String(item.coach_name || '').trim()).filter(Boolean))]
        .sort((a, b) => a.localeCompare(b));

      if (termFilter) {
        data = data.filter(item => termKey(item.term) === termFilter);
      }

      if (coachNameFilter) {
        data = data.filter(item =>
          String(item.coach_name || '').trim().toLocaleLowerCase() === coachNameFilter
        );
      }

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
        filters: { terms, coaches },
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

  async cancelClass(req, res) {
    try {
      const user = req.user || {};
      const {
        cancellation_scope, // 'ALL' or 'INDIVIDUAL'
        sports_course,
        term,
        cancellation_date,
        time_slot,
        start_time,
        end_time,
        stu_num,
        student_name,
        coach_name,
        reason_category,
        reason_details,
      } = req.body;

      if (!cancellation_scope || !['ALL', 'INDIVIDUAL'].includes(cancellation_scope)) {
        return res.status(400).json({ message: "cancellation_scope must be 'ALL' or 'INDIVIDUAL'" });
      }

      if (!sports_course || term === undefined || term === null || !cancellation_date || !reason_category) {
        return res.status(400).json({
          message: 'Missing required fields: sports_course, term, cancellation_date, reason_category',
        });
      }

      const cleanStuNum = stu_num ? String(stu_num).trim() : null;
      if (cancellation_scope === 'INDIVIDUAL' && !cleanStuNum) {
        return res.status(400).json({ message: "stu_num is required when cancellation_scope is 'INDIVIDUAL'" });
      }

      const cleanCourse = String(sports_course).trim();
      const termVal = Number(term);
      const { isoDate, ddmmyyyy } = normalizeDates(cancellation_date);

      if (!isoDate || !ddmmyyyy) {
        return res.status(400).json({ message: 'Invalid cancellation_date format' });
      }

      // Check existing active cancellation
      const existingWhere = {
        sports_course: cleanCourse,
        term: termVal,
        cancellation_date: isoDate,
        cancellation_scope,
        is_active: true,
      };
      if (cancellation_scope === 'INDIVIDUAL') {
        existingWhere.stu_num = cleanStuNum;
      }

      const existing = await SportsClassCancellation.findOne({ where: existingWhere });
      if (existing) {
        return res.status(400).json({
          message: `This class session is already cancelled for ${cancellation_scope === 'ALL' ? 'all students' : `student ${cleanStuNum}`}.`,
          cancellation: existing,
        });
      }

      // Retrieve student / coach names if missing
      let resolvedStudentName = student_name || null;
      let resolvedCoachName = coach_name || null;

      if (cleanStuNum && !resolvedStudentName) {
        const studentRecord = await SportsRegisteredStudents.findOne({
          where: { stu_num: cleanStuNum },
          raw: true,
        });
        if (studentRecord) {
          resolvedStudentName = studentRecord.student_name;
          resolvedCoachName = resolvedCoachName || studentRecord.coach_name;
        }
      }

      const cancellationRecord = await SportsClassCancellation.create({
        cancellation_scope,
        sports_course: cleanCourse,
        term: termVal,
        cancellation_date: isoDate,
        punchdate: ddmmyyyy,
        time_slot: time_slot || null,
        start_time: start_time || null,
        end_time: end_time || null,
        stu_num: cancellation_scope === 'INDIVIDUAL' ? cleanStuNum : null,
        student_name: resolvedStudentName,
        coach_name: resolvedCoachName,
        reason_category,
        reason_details: reason_details ? String(reason_details).trim() : null,
        is_active: true,
        cancelled_by_user_id: user.userId || user.id || 0,
        cancelled_by_username: user.username || user.employeeName || 'System',
        cancelled_by_role: user.role || 'SportsSuperAdmin',
      });

      // Trigger attendance rebuild for affected students so attendance & excel exports update immediately
      const affectedStuNums = [];
      if (cancellation_scope === 'INDIVIDUAL' && cleanStuNum) {
        affectedStuNums.push(cleanStuNum);
      } else if (cancellation_scope === 'ALL') {
        const enrolled = await SportsRegisteredStudents.findAll({
          where: { sports_course: cleanCourse, term: termVal },
          attributes: ['stu_num'],
          raw: true,
        });
        enrolled.forEach(e => {
          if (e.stu_num) affectedStuNums.push(e.stu_num.trim());
        });
      }

      // Rebuild affected students
      for (const sNum of affectedStuNums) {
        try {
          await rebuildAttendanceForStudent(sNum);
        } catch (rbErr) {
          console.warn(`[ClassCancellation] Rebuild warning for ${sNum}:`, rbErr.message);
        }
        await redisClient.del(`sportsAttendanceStudent:${sNum}`);
      }
      await redisClient.del('sportsAttendanceAll');

      return res.json({
        success: true,
        message: cancellation_scope === 'ALL'
          ? `Class on ${ddmmyyyy} cancelled for all students in ${cleanCourse}. Attendance recalculated.`
          : `Class on ${ddmmyyyy} cancelled for student ${cleanStuNum}. Attendance recalculated.`,
        data: cancellationRecord,
        affectedCount: affectedStuNums.length,
      });
    } catch (error) {
      console.error('Error cancelling sports class:', error);
      res.status(500).json({ message: 'Error cancelling sports class', error: error.message });
    }
  },

  async revertCancellation(req, res) {
    try {
      const user = req.user || {};
      const {
        cancellation_id,
        sports_course,
        term,
        cancellation_date,
        cancellation_scope,
        stu_num,
      } = req.body;

      let cancellationRecord = null;
      if (cancellation_id) {
        cancellationRecord = await SportsClassCancellation.findByPk(cancellation_id);
      } else if (sports_course && term !== undefined && cancellation_date && cancellation_scope) {
        const { isoDate } = normalizeDates(cancellation_date);
        const whereClause = {
          sports_course: String(sports_course).trim(),
          term: Number(term),
          cancellation_date: isoDate,
          cancellation_scope,
          is_active: true,
        };
        if (cancellation_scope === 'INDIVIDUAL' && stu_num) {
          whereClause.stu_num = String(stu_num).trim();
        }
        cancellationRecord = await SportsClassCancellation.findOne({ where: whereClause });
      }

      if (!cancellationRecord) {
        return res.status(404).json({ message: 'Active class cancellation record not found.' });
      }

      // Mark cancellation as inactive/reverted
      await cancellationRecord.update({
        is_active: false,
        reverted_by_user_id: user.userId || user.id || 0,
        reverted_by_username: user.username || user.employeeName || 'System',
        reverted_at: new Date(),
      });

      // Rebuild attendance for affected students so session is restored into attendance
      const affectedStuNums = [];
      if (cancellationRecord.cancellation_scope === 'INDIVIDUAL' && cancellationRecord.stu_num) {
        affectedStuNums.push(cancellationRecord.stu_num.trim());
      } else if (cancellationRecord.cancellation_scope === 'ALL') {
        const enrolled = await SportsRegisteredStudents.findAll({
          where: {
            sports_course: cancellationRecord.sports_course,
            term: cancellationRecord.term,
          },
          attributes: ['stu_num'],
          raw: true,
        });
        enrolled.forEach(e => {
          if (e.stu_num) affectedStuNums.push(e.stu_num.trim());
        });
      }

      for (const sNum of affectedStuNums) {
        try {
          await rebuildAttendanceForStudent(sNum);
        } catch (rbErr) {
          console.warn(`[RevertCancellation] Rebuild warning for ${sNum}:`, rbErr.message);
        }
        await redisClient.del(`sportsAttendanceStudent:${sNum}`);
      }
      await redisClient.del('sportsAttendanceAll');

      return res.json({
        success: true,
        message: 'Class cancellation reverted successfully. Session attendance restored.',
        data: cancellationRecord,
        affectedCount: affectedStuNums.length,
      });
    } catch (error) {
      console.error('Error reverting class cancellation:', error);
      res.status(500).json({ message: 'Error reverting class cancellation', error: error.message });
    }
  },

  async getCancellations(req, res) {
    try {
      const { sports_course, term, stu_num, date, is_active } = req.query;
      const where = {};

      if (is_active !== undefined && is_active !== '') {
        where.is_active = is_active === 'true' || is_active === true;
      } else {
        where.is_active = true;
      }

      if (sports_course) {
        where.sports_course = String(sports_course).trim();
      }
      if (term !== undefined && term !== '') {
        where.term = Number(term);
      }
      if (date) {
        const { isoDate, ddmmyyyy } = normalizeDates(date);
        where[Op.or] = [{ cancellation_date: isoDate }, { punchdate: ddmmyyyy }];
      }

      if (stu_num) {
        const cleanStu = String(stu_num).trim();
        where[Op.or] = [
          { cancellation_scope: 'ALL' },
          { cancellation_scope: 'INDIVIDUAL', stu_num: cleanStu },
        ];
      }

      const cancellations = await SportsClassCancellation.findAll({
        where,
        order: [['cancellation_date', 'DESC'], ['created_at', 'DESC']],
        raw: true,
      });

      res.json(cancellations);
    } catch (error) {
      console.error('Error fetching class cancellations:', error);
      res.status(500).json({ message: 'Error fetching class cancellations', error: error.message });
    }
  },
};

module.exports = sportsStudentUniqueScheduleController;