// server/controllers/experientialLearningAuditingController.js
// Controller for Experiential Learning auditing: uniques, filter intelligence, trigger audit

const { Op, fn, col } = require('sequelize');
const sequelize = require('../config/connection');
const DegreeProgressAudit = require('../models/DegreeProgressAudit');
const BatchAcademicYears = require('../models/BatchAcademicYears');
const PgExperientialCoursesCache = require('../models/PgExperientialCoursesCache');
const { getAuditManager } = require('../utils/AuditManager');
const ExperientialLearningShortfall = require('../models/ExperientialLearningShortfall');

// Fixed UG programs per year
const UG_PROGRAMS = {
  1: 'DAPG101',  // Year 1
  2: 'DIPG203',  // Year 2
  3: 'INTS285',  // Year 3
};

// Helper Methods

const isYearCompletedLocal = (academicYearStr) => {
  const parts = academicYearStr.split('-');
  if (parts.length < 2) return false;
  const endYear = parseInt(parts[1], 10);
  // Cutoff: August 31st of the end year
  const cutoffDate = new Date(endYear, 7, 31);
  return new Date() > cutoffDate;
};

const experientialLearningAuditingController = {
  async getUniqueBatches(req, res) {
    try {
      const search = req.query.search || '';
      const where = { class_year: { [Op.not]: null } };
      if (search) where.class_year[Op.iLike] = `%${search}%`;

      const values = await DegreeProgressAudit.findAll({
        attributes: [[fn('DISTINCT', col('class_year')), 'class_year']],
        where,
        order: [[col('class_year'), 'ASC']],
        raw: true,
      });

      const uniqueBatches = values.map(v => v.class_year).filter(val => val && val !== '');
      res.json(uniqueBatches);
    } catch (error) {
      console.error('Error fetching unique batches:', error);
      res.status(500).json({ message: 'Error fetching unique batches', error: error.message });
    }
  },

  async getValidAcademicYears(req, res) {
    try {
      const { batch } = req.query;
      if (!batch) return res.status(400).json({ message: 'Batch required' });

      const batchInfo = await BatchAcademicYears.findOne({ where: { batch } });
      if (!batchInfo) return res.status(404).json({ message: 'Batch not found' });

      res.json(batchInfo.valid_academic_years);
    } catch (error) {
      console.error('Error fetching valid academic years:', error);
      res.status(500).json({ message: 'Error fetching valid academic years', error: error.message });
    }
  },

  async getValidPeriods(req, res) {
    try {
      const { batch, academicYear } = req.query;
      if (!batch || !academicYear) return res.status(400).json({ message: 'Batch and academicYear required' });

      const batchInfo = await BatchAcademicYears.findOne({ where: { batch } });
      if (!batchInfo) return res.status(404).json({ message: 'Batch not found' });

      const validYears = batchInfo.valid_academic_years;
      const yearIndex = validYears.indexOf(academicYear);
      if (yearIndex === -1) return res.status(400).json({ message: 'Invalid academic year for batch' });

      let periods = [];
      if (yearIndex === 0) {
        periods = ['Term-1', 'Term-2', 'Term-3', 'Term-4'];
      } else {
        const semNum = (yearIndex * 2) + 1;
        periods = [`Sem ${semNum}`, `Sem ${semNum + 1}`];
      }

      res.json(periods);
    } catch (error) {
      console.error('Error fetching valid periods:', error);
      res.status(500).json({ message: 'Error fetching valid periods', error: error.message });
    }
  },

  async triggerExperientialLearningAudit(req, res) {
    console.log('[Experiential Audit] Triggered (Inclusive Mode).', req.body);
    const auditManager = getAuditManager();
    let isLocked = false;

    try {
      const { batch, academicYear, period } = req.body;
      if (!batch || !academicYear) {
        return res.status(400).json({ message: 'Batch and academicYear required for audit' });
      }

      if (!auditManager.acquireLock('EXPERIENTIAL', batch)) {
        return res.status(409).json({ message: 'An audit for this batch is already in progress.' });
      }
      isLocked = true;

      // 1. Truncate shortfall table
      await sequelize.query('TRUNCATE TABLE "app"."experiential_learning_shortfall" RESTART IDENTITY CASCADE;');
      auditManager.updateProgress('EXPERIENTIAL', batch, 5);

      // 2. Identify Batch Type
      const isUg = batch.startsWith('UG') || batch.startsWith('BDES');
      const isPg = batch.startsWith('PG');
      if (!isUg && !isPg) {
        return res.status(400).json({ message: 'Audit currently only supports UG, BDES, and PG batches.' });
      }

      // 3. Batch Metadata & Year Range
      const batchMatch = batch.match(/(20\d{2})/);
      if (!batchMatch) return res.status(400).json({ message: 'Invalid batch format (year not found)' });
      const batchStartYear = parseInt(batchMatch[1], 10);

      const normalizedYear = academicYear.replace(/[–—]/g, '-');
      const selectedYearStart = parseInt(normalizedYear.split('-')[0], 10);

      // 4. Determine Mandatory Courses (Cumulative)
      const allMandatory = [];
      for (let y = batchStartYear; y <= selectedYearStart; y++) {
        const loopYearStr = `${y}-${y + 1}`;
        const yearLevel = y - batchStartYear + 1;

        if (isYearCompletedLocal(loopYearStr)) {
          console.log(`[Experiential Audit] Year Level ${yearLevel} (${loopYearStr}) is completed.`);
          if (isUg) {
            const courseCode = UG_PROGRAMS[yearLevel];
            if (courseCode) allMandatory.push({ code: courseCode, level: yearLevel });
          } else {
            const pgCache = await PgExperientialCoursesCache.findAll({
              where: { batch, academic_year: loopYearStr, year_level: yearLevel }
            });
            pgCache.forEach(entry => {
              entry.mandatory_courses.forEach(code => allMandatory.push({ code, level: yearLevel }));
            });
          }
        } else {
          console.log(`[Experiential Audit] Year Level ${yearLevel} (${loopYearStr}) is in-progress/future based on Aug 31 cutoff.`);
        }
      }

      // If nothing is completed yet, we can stop
      if (allMandatory.length === 0) {
        return res.json({ message: 'Experiential audit completed (No completed years to audit yet)', flaggedCount: 0 });
      }

      // 5. Fetch Student Data (Bulk) - Including Max Term for Priority Chain
      const studentProgress = await DegreeProgressAudit.findAll({
        where: { class_year: batch },
        attributes: [
          'student_id',
          [sequelize.fn('MAX', sequelize.cast(sequelize.col('my_term'), 'INTEGER')), 'max_term']
        ],
        group: ['student_id'],
        raw: true
      });

      const progressMap = {};
      studentProgress.forEach(p => progressMap[p.student_id] = parseInt(p.max_term) || 0);

      const auditRecords = await DegreeProgressAudit.findAll({
        where: {
          class_year: batch,
          pe_group_name: { [Op.iLike]: '%Experiential Learning Programs%' },
          enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] }
        },
        attributes: ['student_id', 'student_name', 'course_code', 'grade_result'],
        raw: true
      });

      const students = await DegreeProgressAudit.findAll({
        where: {
          class_year: batch,
          enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] }
        },
        attributes: ['student_id', 'student_name'],
        group: ['student_id', 'student_name'],
        raw: true
      });

      // 6. Map students to their history
      const studentHistories = {};
      students.forEach(s => {
        studentHistories[s.student_id] = {
          name: s.student_name,
          passes: new Set(),
          enrolled: new Set(),
          attempted: new Set()
        };
      });

      auditRecords.forEach(r => {
        if (studentHistories[r.student_id]) {
          const isPass = r.grade_result && r.grade_result.trim().toLowerCase() === 'pass';
          const isInProgress = (r.grade_result === null || r.grade_result === undefined || r.grade_result === '');
          const code = r.course_code;

          studentHistories[r.student_id].attempted.add(code);

          if (isPass) studentHistories[r.student_id].passes.add(code);
          else if (isInProgress) studentHistories[r.student_id].enrolled.add(code);
        }
      });

      // 7. Perform Analysis
      let flaggedCount = 0;
      const flaggedResults = [];

      const studentEntries = Object.entries(studentHistories);
      const totalStudents = studentEntries.length;

      for (let i = 0; i < totalStudents; i++) {
        const [studentId, history] = studentEntries[i];
        if (i % 20 === 0) auditManager.updateProgress('EXPERIENTIAL', batch, 10 + (i / totalStudents) * 85);
        
        const missing = [];
        const failed = [];

        // --- Logic A: Mandatory Course Thresholds (Priority Chain) ---
        const maxMyTerm = progressMap[studentId] || 0;
        let chain = [];

        switch (maxMyTerm) {
          case 1: chain = ['Term-2', 'Term-1']; break;
          case 2: chain = ['Term-4', 'Term-3']; break;
          case 3: chain = ['Internship-1', 'Term-4']; break;
          case 4: chain = ['Sem-3', 'Internship-1', 'Term-4']; break;
          case 5: chain = ['Sem-4', 'Sem-3']; break;
          case 6: chain = ['Internship-2', 'Sem-4']; break;
          case 7: chain = ['Sem-5', 'Internship-2']; break;
          case 8: chain = ['Sem-6', 'Sem-5']; break;
          case 9: chain = ['Sem-7', 'Sem-6']; break;
          case 10: chain = ['Sem-8', 'Sem-7']; break;
          default:
            if (maxMyTerm > 0) chain = [`Sem-${maxMyTerm}`, `Sem-${maxMyTerm - 1}`];
            break;
        }

        let studentMandatory = [];
        if (isUg) {
          if (maxMyTerm >= 3) studentMandatory.push({ code: UG_PROGRAMS[1], level: 1 });
          if (maxMyTerm >= 6) studentMandatory.push({ code: UG_PROGRAMS[2], level: 2 });
          if (maxMyTerm >= 9) studentMandatory.push({ code: UG_PROGRAMS[3], level: 3 });
        } else {
          studentMandatory = allMandatory;
        }

        for (const req of studentMandatory) {
          if (!req.code) continue;
          if (!history.passes.has(req.code)) {
            if (history.enrolled.has(req.code)) {
              failed.push(req.code);
            } else {
              missing.push(req.code);
            }
          }
        }

        // --- Logic B: General Failure Check (Historical Audit) ---
        // Check ALL Experiential Learning courses the student has attempted up to their current max term
        for (const attemptedCode of history.attempted) {
          if (!history.passes.has(attemptedCode) && !history.enrolled.has(attemptedCode)) {
            // This is an EL course they attempted but haven't passed or currently enrolling (In-Progress)
            // It means they have a grade that is NOT 'Pass' (e.g., 'Fail', 'D', 'W')
            failed.push(attemptedCode);
          }
        }

        if (missing.length > 0 || failed.length > 0) {
          await ExperientialLearningShortfall.upsert({
            student_id: studentId,
            student_name: history.name,
            batch,
            academic_year: normalizedYear,
            year_level: maxMyTerm,
            batch_type: isUg ? 'UG' : 'PG',
            missing_programs: [...new Set(missing)],
            failed_programs: [...new Set(failed)],
            audit_date: new Date()
          });
          flaggedCount++;
          flaggedResults.push({ student_id: studentId, name: history.name });
        }
      }

      // 8. Output
      console.log(`[Experiential Audit] Finished. Total Flagged: ${flaggedCount}`);
      auditManager.updateProgress('EXPERIENTIAL', batch, 100);

      try {
        const { getIo } = require('../socket');
        const io = getIo();
        io.emit('auditUpdate', { type: 'EXPERIENTIAL', batch, academicYear, period });
      } catch (e) { console.error('Socket emit failed', e); }

      res.json({ message: 'Experiential Learning audit completed', flaggedCount, flaggedStudents: flaggedResults });

    } catch (error) {
      console.error('[Experiential Audit] CRITICAL ERROR:', error);
      res.status(500).json({ message: 'Error triggering experiential learning audit', error: error.message });
    } finally {
      if (isLocked) {
        auditManager.releaseLock('EXPERIENTIAL', batch);
      }
    }
  },

  async getAuditData(req, res) {
    try {
      const { batch, academicYear, page = 1, limit = 100, search = '' } = req.query;

      const where = {};
      if (batch) where.batch = batch;
      if (academicYear) where.academic_year = academicYear;

      if (search) {
        where.student_name = { [Op.iLike]: `%${search}%` };
      }

      const totalCount = await ExperientialLearningShortfall.count({
        where,
        distinct: true,
        col: 'student_id'
      });
      const offset = (parseInt(page) - 1) * parseInt(limit);

      const rows = await ExperientialLearningShortfall.findAll({
        where,
        order: [['student_name', 'ASC']],
        limit: parseInt(limit),
        offset,
        raw: true
      });

      res.json({
        data: rows,
        stats: { totalShortfalls: totalCount },
        total: totalCount,
        page: parseInt(page),
        pages: Math.ceil(totalCount / parseInt(limit))
      });
    } catch (error) {
      console.error('Error fetching Experiential audit data:', error);
      res.status(500).json({ message: 'Error fetching audit data', error: error.message });
    }
  },

  async getFlaggedStudents(req, res) {
    try {
      const { batch, academicYear, yearLevel, batchType } = req.query;
      const where = {};
      if (batch) where.batch = batch;
      if (academicYear) where.academic_year = academicYear;
      if (yearLevel) where.year_level = yearLevel;
      if (batchType) where.batch_type = batchType;

      const students = await ExperientialLearningShortfall.findAll({
        where,
        order: [['student_name', 'ASC']],
        raw: true,
      });

      res.json(students);
    } catch (error) {
      console.error('Error fetching flagged experiential students:', error);
      res.status(500).json({ message: 'Error fetching flagged students', error: error.message });
    }
  },
};

module.exports = experientialLearningAuditingController;