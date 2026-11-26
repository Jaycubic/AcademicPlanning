// server/controllers/experientialLearningAuditingController.js
// Controller for Experiential Learning auditing: uniques, filter intelligence, trigger audit

const { Op, fn, col } = require('sequelize');
const sequelize = require('../../../config/connection');
const DegreeProgressAudit = require('../../../models/DegreeProgressAudit');
const BatchAcademicYears = require('../../../models/BatchAcademicYears');
const PgExperientialCoursesCache = require('../../../models/PgExperientialCoursesCache');
const { getAuditManager } = require('../../../utils/AuditManager');
const ExperientialLearningShortfall = require('../../../models/ExperientialLearningShortfall');
const { runExperientialLearningAudit } = require('../../../service/audit/auditEngine');
const { buildCohortFilter } = require('../../../utils/cohortFilter');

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
    // console.log('[Experiential Audit] Triggered (Inclusive Mode).', req.body);
    const auditManager = getAuditManager();
    let isLocked = false;

    const { batch, academicYear, period, fourthYearIds, cohortMode, auditMode } = req.body;
    // auditMode accepted but Experiential audit is inherently cumulative (tag along)
    if (!batch || !academicYear) {
      return res.status(400).json({ message: 'Batch and academicYear required for audit' });
    }
    const cohortFilter = buildCohortFilter(fourthYearIds, cohortMode || 'include');

    try {
      if (!(await auditManager.acquireLock('EXPERIENTIAL', batch))) {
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

      // 4. Determine Mandatory Courses
      const isSpecific = auditMode === 'specific';
      const allMandatory = [];

      if (isSpecific) {
        // Specific mode: only check the program for the selected year level
        const currentYearLevel = selectedYearStart - batchStartYear + 1;
        const currentYearStr = `${selectedYearStart}-${selectedYearStart + 1}`;

        if (isYearCompletedLocal(currentYearStr)) {
          console.log(`[Experiential Audit] Specific mode: Year Level ${currentYearLevel} (${currentYearStr}) is completed. Checking its program.`);
          if (isUg) {
            const courseCode = UG_PROGRAMS[currentYearLevel];
            if (courseCode) allMandatory.push({ code: courseCode, level: currentYearLevel });
          } else {
            const pgCache = await PgExperientialCoursesCache.findAll({
              where: { batch, academic_year: currentYearStr, year_level: currentYearLevel }
            });
            pgCache.forEach(entry => {
              entry.mandatory_courses.forEach(code => allMandatory.push({ code, level: currentYearLevel }));
            });
          }
        } else {
          console.log(`[Experiential Audit] Specific mode: Year Level ${currentYearLevel} (${currentYearStr}) is in-progress/future. Nothing to audit.`);
        }
      } else {
        // Across mode: cumulative — check all completed years up to selected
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
      }

      // If nothing is completed yet, we can stop
      if (allMandatory.length === 0) {
        return res.json({ message: 'Experiential audit completed (No completed years to audit yet)', flaggedCount: 0 });
      }

      // 5. Fetch Student Data (Bulk) - Including Max Term for Priority Chain
      const studentProgress = await DegreeProgressAudit.findAll({
        where: { class_year: batch, ...cohortFilter },
        attributes: [
          'student_id',
          [
            sequelize.literal(`MAX(CASE WHEN "my_term" ~ '^[0-9]+(\\.[0-9]+)?$' THEN CAST("my_term" AS NUMERIC) ELSE NULL END)`),
            'max_term'
          ]
        ],
        group: ['student_id'],
        raw: true
      });

      const progressMap = {};
      studentProgress.forEach(p => progressMap[p.student_id] = parseInt(p.max_term) || 0);

      const auditRecords = await DegreeProgressAudit.findAll({
        where: {
          class_year: batch,
          ...cohortFilter,
          pe_group_name: { [Op.iLike]: '%Experiential Learning Programs%' },
          enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] }
        },
        attributes: ['student_id', 'student_name', 'course_code', 'grade_result'],
        raw: true
      });

      const students = await DegreeProgressAudit.findAll({
        where: {
          class_year: batch,
          ...cohortFilter,
          enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] }
        },
        attributes: ['student_id', 'student_name'],
        group: ['student_id', 'student_name'],
        raw: true
      });

      // 6. Native Offload
      const params = {
        is_ug: isUg,
        all_mandatory: allMandatory,
        ug_programs: isUg ? UG_PROGRAMS : {},
        normalized_year: normalizedYear,
        batch,
        batch_type: isUg ? 'UG' : 'PG'
      };

      const resultsStr = await runExperientialLearningAudit(
        JSON.stringify(auditRecords),
        JSON.stringify(students),
        JSON.stringify(progressMap),
        JSON.stringify(params)
      );
      
      const results = JSON.parse(resultsStr);
      let flaggedCount = 0;
      const flaggedResults = [];

      for (let i = 0; i < results.length; i++) {
        const r = results[i];
        if (i % 20 === 0) auditManager.updateProgress('EXPERIENTIAL', batch, 10 + (i / results.length) * 85);
        
        await ExperientialLearningShortfall.upsert({
          student_id: r.student_id,
          student_name: r.student_name,
          batch,
          academic_year: normalizedYear,
          year_level: r.year_level,
          batch_type: r.batch_type,
          missing_programs: r.missing_programs,
          failed_programs: r.failed_programs,
          audit_date: new Date()
        });
        flaggedCount++;
        flaggedResults.push({ student_id: r.student_id, name: r.student_name });
      }

      // 8. Output
      console.log(`[Experiential Audit] Finished. Total Flagged: ${flaggedCount}`);
      auditManager.updateProgress('EXPERIENTIAL', batch, 100);

      try {
        const { getIo } = require('../../../socket');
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