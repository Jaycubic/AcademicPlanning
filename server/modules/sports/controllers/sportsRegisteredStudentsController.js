// server/controllers/sportsRegisteredStudentsController.js
const { Op, fn, col } = require('sequelize');
const redisClient = require('../../../utils/redisClient');
const sequelize = require('../../../config/connection');
const SportsRegisteredStudents = require('../../../models/SportsRegisteredStudents');
const { requestAttendanceSync } = require('../../../service/attendanceSyncTrigger');
const { cacheSportsRegisteredStudents } = require('../../../service/cacheSportsRegisteredStudents'); // Import to trigger refresh on writes
const { importSportsRegisteredStudentsData, importSportsCourseSetupData, importAddDropData, importRescheduledSportsData } = require('./importSportsRegisteredStudentsController');
const { parseSportsTerm } = require('../../../utils/sportsTerm');
const { getDisqualifiedStudentKeysFromTracking } = require('../../../service/sportsStudentEligibilityLookup');
const { studentNumberKey } = require('../../../utils/sportsStudentEligibility');
require('dotenv').config();

async function isIneligibleStudent(studentNumber) {
  const disqualifiedKeys = await getDisqualifiedStudentKeysFromTracking([studentNumber]);
  return disqualifiedKeys.has(studentNumberKey(studentNumber));
}

const sportsRegisteredStudentsController = {
  async getAllSportsRegisteredStudents(req, res) {
    try {
      const page = parseInt(req.query.page) || 1;
      const limit = parseInt(req.query.limit) || 100;
      const offset = (page - 1) * limit;
      const search = req.query.search || '';
      const sortField = req.query.sortField || 'id';
      const sortDir = req.query.sortDir || 'ASC';

      // Build filters
      const filters = {};

      // Efficient search: Fuzzy-like on student_name (leveraging trgm index) or exact/iLike on stu_num
      if (search) {
        filters[Op.or] = [
          { student_name: { [Op.iLike]: `%${search}%` } }, // Supports fuzzy via trgm
          { stu_num: { [Op.iLike]: `%${search}%` } },
        ];
      }

      // Efficient filters on sports_course and term (exact or comma-separated)
      const filterColumns = ['sports_course', 'term'];
      for (const column of filterColumns) {
        if (req.query[column]) {
          const vals = req.query[column].split(',');
          const nonEmpty = vals.filter(v => v !== '');
          const hasBlank = vals.includes('');
          const colFilter = [];
          if (nonEmpty.length > 0) {
            colFilter.push({ [Op.in]: nonEmpty });
          }
          if (hasBlank) {
            colFilter.push({ [Op.is]: null });
          }
          if (colFilter.length > 0) {
            filters[column] = { [Op.or]: colFilter };
          }
        }
      }

      // Order
      const order = [[sortField, sortDir]];

      if (Object.keys(filters).length > 0 || search) {
        // If filters or search present, query DB
        const { count, rows } = await SportsRegisteredStudents.findAndCountAll({
          where: filters,
          limit,
          offset,
          order,
        });
        res.json({
          data: rows,
          total: count,
          page,
          pages: Math.ceil(count / limit),
        });
      } else {
        // No filters: Try Redis first
        const cachedTotal = await redisClient.get('totalSportsRegisteredStudentsCount');
        const cachedPageData = await redisClient.get(`sportsRegisteredStudents:page:${page}`);
        if (cachedTotal && cachedPageData) {
          const total = JSON.parse(cachedTotal).total;
          const data = JSON.parse(cachedPageData);
          res.json({
            data,
            total,
            page,
            pages: Math.ceil(total / limit),
          });
        } else {
          // Fallback to DB if cache miss
          const { count, rows } = await SportsRegisteredStudents.findAndCountAll({
            limit,
            offset,
            order,
          });
          res.json({
            data: rows,
            total: count,
            page,
            pages: Math.ceil(count / limit),
          });
          // Trigger cache refresh in background
          cacheSportsRegisteredStudents();
        }
      }
    } catch (error) {
      console.error('Error fetching sports registered students:', error);
      res.status(500).json({ message: 'Error fetching sports registered students', error: error.message });
    }
  },

  async getUniqueSportsCoursesWithCoaches(req, res) {
    try {
      const search = req.query.search || '';
      const where = {};
      if (search) {
        where[Op.or] = [
          { sports_course: { [Op.iLike]: `%${search}%` } },
          { coach_name: { [Op.iLike]: `%${search}%` } },
        ];
      }

      const uniqueCourses = await SportsRegisteredStudents.findAll({
        attributes: [
          [fn('DISTINCT', col('sports_course')), 'sports_course'],
          [fn('MAX', col('coach_name')), 'coach_name'], // Assuming one coach per course; use MAX or FIRST
        ],
        where,
        group: ['sports_course'],
        order: [[col('sports_course'), 'ASC']],
        raw: true,
      });

      const formatted = uniqueCourses.map(v => ({
        sports_course: v.sports_course,
        coach_name: v.coach_name,
      })).filter(item => item.sports_course && item.coach_name);

      res.json(formatted);
    } catch (error) {
      console.error('Error fetching unique sports courses with coaches:', error);
      res.status(500).json({ message: 'Error fetching unique sports courses with coaches', error: error.message });
    }
  },

  async createAddDropRecord(req, res) {
    try {
      const { stu_num, student_name, term, sports_course, old_sports_course, add_drop_date } = req.body;
      const parsedTerm = parseSportsTerm(term);
      if (!stu_num || !student_name || parsedTerm === null || !sports_course || !add_drop_date) {
        return res.status(400).json({ message: 'Missing required fields for add/drop' });
      }
      if (old_sports_course === sports_course) {
        return res.status(400).json({ message: 'New sports course must be different from old' });
      }
      if (await isIneligibleStudent(stu_num)) {
        return res.status(400).json({ message: 'Student is missing from Student Tracking or has an excluded status.' });
      }

      // Format date to dd-mm-yyyy
      const dateObj = new Date(add_drop_date + 'T00:00:00');
      if (isNaN(dateObj.getTime())) {
        return res.status(400).json({ message: 'Invalid date format' });
      }
      const day = String(dateObj.getDate()).padStart(2, '0');
      const month = String(dateObj.getMonth() + 1).padStart(2, '0');
      const year = dateObj.getFullYear();
      const formattedDate = `${day}-${month}-${year}`;

      // Auto-fill coach_name if not provided (fetch from mapping for new course)
      let finalCoachName = req.body.coach_name;
      if (!finalCoachName) {
        const mapping = await SportsRegisteredStudents.findOne({
          where: { sports_course },
          attributes: ['coach_name'],
          raw: true,
        });
        if (!mapping) {
          return res.status(400).json({ message: 'No coach mapping found for sports course' });
        }
        finalCoachName = mapping.coach_name;
      }

      // Drop old enrollment if exists (update existing record)
      if (old_sports_course) {
        const existing = await SportsRegisteredStudents.findOne({
          where: {
            stu_num,
            sports_course: old_sports_course,
            term: parsedTerm,
            [Op.or]: [
              { add_drop_date: { [Op.is]: null } },        // was never filled
              { add_drop_date: '' },                       // empty string case
              { add_drop_date: { [Op.iLike]: `% - ENROLLED` } }, // still marked as ENROLLED
            ],
          },
        });

        if (existing) {
          await existing.update({
            add_drop_date: `${formattedDate} - DROPPED`,
          });
        }
      }


      // Create new enrollment record.
      // Guard against the unique constraint (stu_num, sports_course, term):
      // if the student was previously dropped from the same course in the same term,
      // re-activate that existing row instead of crashing with a duplicate-key error.
      const enrolledValue = `${formattedDate} - ENROLLED`;
      const [newRecord, created] = await SportsRegisteredStudents.findOrCreate({
        where: { stu_num, sports_course, term: parsedTerm },
        defaults: {
          student_name,
          coach_name: finalCoachName,
          add_drop_date: enrolledValue,
        },
      });
      if (!created) {
        // Row already exists (likely in DROPPED state) — re-activate it.
        await newRecord.update({
          student_name,
          coach_name: finalCoachName,
          add_drop_date: enrolledValue,
        });
      }

      // Refresh cache after write
      cacheSportsRegisteredStudents();
      requestAttendanceSync();   // Add/Drop: rebuild attendance now

      res.status(201).json({ message: 'Enrollment updated successfully', record: newRecord });
    } catch (error) {
      console.error('Error creating add/drop record:', error);
      res.status(500).json({ message: 'Error creating add/drop record', error: error.message });
    }
  },

  async createSportsRegisteredStudent(req, res) {
    try {
      const { sports_course, stu_num, student_name, coach_name, term, add_drop_date } = req.body;
      const parsedTerm = parseSportsTerm(term);
      if (!sports_course || !stu_num || !student_name || !coach_name || parsedTerm === null) {
        return res.status(400).json({ message: 'Missing required fields' });
      }
      if (await isIneligibleStudent(stu_num)) {
        return res.status(400).json({ message: 'Student is missing from Student Tracking or has an excluded status.' });
      }

      const newRecord = await SportsRegisteredStudents.create({
        sports_course,
        stu_num,
        student_name,
        coach_name,
        term: parsedTerm,
        add_drop_date, // Optional for regular create
      });

      // Refresh cache after write
      cacheSportsRegisteredStudents();
      requestAttendanceSync();   // Add/Drop: rebuild attendance now

      res.status(201).json({ message: 'Sports registered student created successfully', record: newRecord });
    } catch (error) {
      console.error('Error creating sports registered student:', error);
      res.status(500).json({ message: 'Error creating sports registered student', error: error.message });
    }
  },

  async getSportsRegisteredStudentById(req, res) {
    try {
      const { id } = req.params;
      const record = await SportsRegisteredStudents.findByPk(id);
      if (!record) {
        return res.status(404).json({ message: 'Record not found' });
      }
      res.json(record);
    } catch (error) {
      console.error('Error fetching sports registered student:', error);
      res.status(500).json({ message: 'Error fetching sports registered student', error: error.message });
    }
  },

  async updateSportsRegisteredStudent(req, res) {
    try {
      const { id } = req.params;
      const { sports_course, stu_num, student_name, coach_name, term, add_drop_date } = req.body;

      const record = await SportsRegisteredStudents.findByPk(id);
      if (!record) {
        return res.status(404).json({ message: 'Record not found' });
      }
      const nextStudentNumber = stu_num === undefined ? record.stu_num : stu_num;
      if (await isIneligibleStudent(nextStudentNumber)) {
        return res.status(400).json({ message: 'Student is missing from Student Tracking or has an excluded status.' });
      }

      const updateData = {};
      if (sports_course !== undefined) updateData.sports_course = sports_course;
      if (stu_num !== undefined) updateData.stu_num = stu_num;
      if (student_name !== undefined) updateData.student_name = student_name;
      if (coach_name !== undefined) updateData.coach_name = coach_name;
      if (term !== undefined) {
        const parsedTerm = parseSportsTerm(term);
        if (parsedTerm === null) {
          return res.status(400).json({ message: 'Term is required and must be a positive number' });
        }
        updateData.term = parsedTerm;
      }
      if (add_drop_date !== undefined) updateData.add_drop_date = add_drop_date; // Optional

      await record.update(updateData);

      // Refresh cache after write
      cacheSportsRegisteredStudents();
      requestAttendanceSync();   // Add/Drop: rebuild attendance now

      res.json({ message: 'Sports registered student updated successfully', record });
    } catch (error) {
      console.error('Error updating sports registered student:', error);
      res.status(500).json({ message: 'Error updating sports registered student', error: error.message });
    }
  },

  async deleteSportsRegisteredStudent(req, res) {
    try {
      const { id } = req.params;
      const record = await SportsRegisteredStudents.findByPk(id);
      if (!record) {
        return res.status(404).json({ message: 'Record not found' });
      }
      await record.destroy();

      // Refresh cache after write
      cacheSportsRegisteredStudents();
      requestAttendanceSync();   // Add/Drop: rebuild attendance now

      res.json({ message: 'Sports registered student deleted successfully' });
    } catch (error) {
      console.error('Error deleting sports registered student:', error);
      res.status(500).json({ message: 'Error deleting sports registered student', error: error.message });
    }
  },

  async importFromSheet(req, res) {
    try {
      const response = await importSportsRegisteredStudentsData();
      if (response.success) {
        cacheSportsRegisteredStudents();
        requestAttendanceSync();   // Add/Drop: rebuild attendance now
        res.json({
          message: response.message,
          importedCount: response.importedCount,
          ineligibleCount: response.ineligibleCount || 0,
          ineligibleRecords: response.ineligibleRecords || [],
          reportText: response.reportText || null,
          reportFileName: response.reportFileName || null,
        });
      } else {
        res.status(400).json({
          message: response.message,
          importedCount: response.importedCount || 0,
          ineligibleCount: response.ineligibleCount || 0,
          ineligibleRecords: response.ineligibleRecords || [],
          reportText: response.reportText || null,
          reportFileName: response.reportFileName || null,
        });
      }
    } catch (error) {
      console.error('Error importing sports registered students from sheet:', error);
      res.status(500).json({ message: 'Error importing sports registered students', error: error.message });
    }
  },

  async importScheduleFromSheet(req, res) {
    try {
      const response = await importSportsCourseSetupData();
      if (response.success) {
        // No cache helper for course setup yet? Or does it use same? 
        // Assuming no strict cache invalidation needed for schedule yet or handled elsewhere.
        // If there was a cache service for course setup, I would call it.
        // For now just respond.
        res.json({ message: response.message });
      } else {
        res.status(400).json({ message: response.message });
      }
    } catch (error) {
      console.error('Error importing sports course schedule from sheet:', error);
      res.status(500).json({ message: 'Error importing sports course schedule', error: error.message });
    }
  },

  async importAddDrop(req, res) {
    try {
      const response = await importAddDropData();
      if (response.success) {
        cacheSportsRegisteredStudents();
        requestAttendanceSync();   // Add/Drop: rebuild attendance now
        res.json({
          message: response.message,
          addedCount: response.addedCount,
          droppedCount: response.droppedCount,
          ineligibleCount: response.ineligibleCount || 0,
          ineligibleRecords: response.ineligibleRecords || [],
          reportText: response.reportText || null,
          reportFileName: response.reportFileName || null,
        });
      } else {
        console.warn('[SportsRegisteredStudents] importAddDrop returned failure:', response.message);
        res.status(400).json({
          message: response.message,
          error: response.message,
          addedCount: response.addedCount || 0,
          droppedCount: response.droppedCount || 0,
          ineligibleCount: response.ineligibleCount || 0,
          ineligibleRecords: response.ineligibleRecords || [],
          reportText: response.reportText || null,
          reportFileName: response.reportFileName || null,
        });
      }
    } catch (error) {
      console.error('Error importing Add/Drop data:', error);
      res.status(500).json({ message: error.message || 'Error importing Add/Drop data', error: error.message });
    }
  },

  async importRescheduledData(req, res) {
    try {
      const response = await importRescheduledSportsData();
      if (response.success) {
        res.json({ message: response.message });
      } else {
        res.status(400).json({ message: response.message });
      }
    } catch (error) {
      console.error('Error importing rescheduled sports data:', error);
      res.status(500).json({ message: 'Error importing rescheduled sports data', error: error.message });
    }
  },
};

module.exports = sportsRegisteredStudentsController;