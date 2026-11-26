// server/controllers/foundationCoreAuditingController.js
// Controller for Foundation Core auditing: corrected term mapping, filter intelligence, trigger audit

const { Op, fn, col } = require('sequelize');
const sequelize = require('../../../config/connection');
const DegreeProgressAudit = require('../../../models/DegreeProgressAudit');
const BatchAcademicYears = require('../../../models/BatchAcademicYears');
const FoundationCoursesCache = require('../../../models/FoundationCoursesCache');
const FoundationCoreShortfall = require('../../../models/FoundationCoreShortfall');
const Annexure = require('../../../models/Annexure');
const { getAuditManager } = require('../../../utils/AuditManager');
const { runFoundationCoreAudit } = require('../../../service/audit/auditEngine');
const { buildCohortFilter } = require('../../../utils/cohortFilter');

/**
 * Maps the user-selected period to the Annexure semester format.
 * Annexure uses: 'Sem 1/2', 'Sem 3', 'Sem 4', 'Sem 5', etc.
 */
const periodToAnnexureSem = (period) => {
  if (!period) return null;
  if (period.startsWith('Term-')) return 'Sem 1/2'; // Year 1 terms → Sem 1/2
  if (period.startsWith('Sem ')) {
    const semNum = parseInt(period.split(' ')[1]);
    if (semNum <= 2) return 'Sem 1/2';
    return `Sem ${semNum}`;
  }
  return null;
};

// Regex to parse period from course_offering_id (e.g., UGSEM4C -> SEM 4, UGTERM2AA -> TERM 2)
const periodRegex = /(TERM|SEM)(\d+)/i;

/**
 * Intelligent parser for course_offering_id
 * Translates strings like UGTERM2AA to "Term-2" and UGSEM4C to "Sem-4"
 */
const getRecordPeriod = (courseOfferingId) => {
  if (!courseOfferingId) return null;
  // Ignore sports courses
  if (courseOfferingId.startsWith('PUTERM') || courseOfferingId.startsWith('PUSEM')) return null;

  const match = courseOfferingId.match(periodRegex);
  if (match) {
    const pType = match[1].toUpperCase().startsWith('SEM') ? 'Sem' : 'Term';
    const pNum = parseInt(match[2]);
    return `${pType}-${pNum}`;
  }
  return null;
};

/**
 * Maps logical period to numeric my_term
 * Corrected Mapping based on User Request:
 * 1: Sem 1 (Terms 1 & 2), 2: Sem 2 (Terms 3 & 4), 3: Internship 1, 4: Sem 3, 5: Sem 4, etc.
 */
const periodToMyTerm = (period) => {
  if (!period) return 0;
  const standardPeriod = period.replace(' ', '-');

  if (standardPeriod.startsWith('Term-')) {
    const num = parseInt(standardPeriod.split('-')[1]);
    if (num <= 2) return 1; // Sem 1
    if (num <= 4) return 2; // Sem 2
    return 1;
  }
  if (standardPeriod.startsWith('Sem-')) {
    const num = parseInt(standardPeriod.split('-')[1]);
    if (num === 1) return 1;
    if (num === 2) return 2;
    if (num === 3) return 4; // 3 is Internship 1
    if (num === 4) return 5;
    if (num === 5) return 7; // 6 is Internship 2
    if (num === 6) return 8;
    if (num === 7) return 9;
    if (num === 8) return 10;
  }
  if (standardPeriod.startsWith('Internship-')) {
    const num = parseInt(standardPeriod.split('-')[1]);
    if (num === 1) return 3;
    if (num === 2) return 6;
  }
  return 0;
};

/**
 * Global Check: Searches student history for a 'Pass' grade in a mandatory course.
 */
const checkRequirements = (mandatory, records) => {
  const missing = [];
  const failed = [];

  for (const courseCode of mandatory) {
    const attempts = records.filter(r => r.course_code === courseCode);
    if (attempts.length === 0) {
      missing.push(courseCode);
    } else {
      const hasPassed = attempts.some(a =>
        a.grade_result && a.grade_result.trim().toLowerCase() === 'pass'
      );
      if (!hasPassed) {
        // Only flag as failed if there is an official 'Fail' grade.
        // If grade is null/undefined, the student is likely currently enrolled.
        const failRecord = attempts.find(a =>
          a.grade_result && a.grade_result.trim().toLowerCase() === 'fail'
        );
        if (failRecord) {
          const letter = failRecord.grade || 'F';
          failed.push(`${courseCode} (${letter})`);
        }
      }
    }
  }
  return { missing, failed };
};

/**
 * Intelligent mandatory course lookup
 * Handles batch normalization (B -> UG) and comma-separated batch lists in cache
 */
const findMandatoryCourses = async (studentBatch, academicYear, yearLevel) => {
  // Normalize batch: BDES2024 -> UGDES2024
  let normalized = studentBatch;
  if (studentBatch.startsWith('B')) {
    normalized = 'UG' + studentBatch.substring(1);
  }

  // Fetch relevant entries
  const cacheEntries = await FoundationCoursesCache.findAll({
    where: { academic_year: academicYear, year_level: yearLevel }
  });

  // Match against comma-separated list
  const match = cacheEntries.find(entry => {
    const batchList = entry.batch.split(',').map(b => b.trim());
    return batchList.includes(normalized) || batchList.includes(studentBatch);
  });

  return match ? match.mandatory_courses : [];
};

const foundationCoreAuditingController = {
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
      } else if (yearIndex === 1) {
        periods = ['Internship-1', 'Sem-3', 'Sem-4'];
      } else {
        const baseSem = (yearIndex * 2) + 1;
        if (yearIndex === 2) periods = ['Internship-2', 'Sem-5', 'Sem-6'];
        else periods = [`Sem-${baseSem}`, `Sem-${baseSem + 1}`];
      }

      res.json(periods);
    } catch (error) {
      console.error('Error fetching valid periods:', error);
      res.status(500).json({ message: 'Error fetching valid periods', error: error.message });
    }
  },

  async triggerFoundationCoreAudit(req, res) {
    // console.log('[Foundation Core Audit] Triggered (Inclusive Mode).', req.body);
    const { batch, academicYear, period, fourthYearIds, cohortMode, auditMode } = req.body;
    if (!batch || !academicYear) {
      return res.status(400).json({ message: 'Batch and academicYear required' });
    }
    const cohortFilter = buildCohortFilter(fourthYearIds, cohortMode || 'include');
    const isSpecific = auditMode === 'specific';

    const auditManager = getAuditManager();
    let isLocked = false;

    try {
      if (!(await auditManager.acquireLock('FOUNDATION', batch))) {
        return res.status(409).json({ message: 'An audit for this batch is already in progress.' });
      }
      isLocked = true;

      // Truncate shortfall table
      await sequelize.query('TRUNCATE TABLE "app"."foundation_core_shortfall" RESTART IDENTITY CASCADE;');
      auditManager.updateProgress('FOUNDATION', batch, 5);

      // 1. Fetch ALL records for the batch
      const audits = await DegreeProgressAudit.findAll({
        where: {
          class_year: batch,
          ...cohortFilter,
          enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] },
        },
        attributes: ['student_id', 'student_name', 'course_code', 'course_offering_id', 'grade_result', 'grade', 'my_term', 'pe_group_name'],
        raw: true
      });

      if (audits.length === 0) {
        return res.json({ message: 'Foundation Core audit completed', flaggedCount: 0 });
      }

      // 2. Preparation: Mandatory course cache lookups
      const batchMatch = batch.match(/(20\d{2})/);
      const batchStartYear = parseInt(batchMatch[1], 10);
      const year1Acad = `${batchStartYear}-${batchStartYear + 1}`;
      const year2Acad = `${batchStartYear + 1}-${batchStartYear + 2}`;

      const m1Courses = await findMandatoryCourses(batch, year1Acad, 1);
      const m2Courses = await findMandatoryCourses(batch, year2Acad, 2);

      // 3. Target my_term from user selection
      const targetMyTerm = period ? periodToMyTerm(period) : 999;

      // Specific mode: use Annexure to find which Foundation Core courses belong to this semester
      let specificM1 = m1Courses;
      let specificM2 = m2Courses;
      let specificMode = false;
      if (isSpecific) {
        specificMode = true;
        const annexureSem = periodToAnnexureSem(period);
        console.log(`[Foundation Core Audit] Specific mode: period=${period}, annexureSem=${annexureSem}, targetMyTerm=${targetMyTerm}`);

        if (annexureSem) {
          // Query Annexure for Foundation Core courses in this specific semester
          const annexureFcCourses = await Annexure.findAll({
            where: {
              batch,
              semester: annexureSem,
              category: { [Op.iLike]: '%Foundation Core%' }
            },
            attributes: ['course_code'],
            raw: true
          });

          const annexureCodes = annexureFcCourses.map(a => a.course_code);
          console.log(`[Foundation Core Audit] Annexure found ${annexureCodes.length} FC courses for ${annexureSem}: [${annexureCodes.join(', ')}]`);

          if (annexureCodes.length === 0) {
            // No Foundation Core courses exist in this semester → skip entirely
            console.log(`[Foundation Core Audit] No Foundation Core courses in ${annexureSem}. Returning 0.`);
            auditManager.updateProgress('FOUNDATION', batch, 100);
            return res.json({ message: `Foundation Core audit skipped (No FC courses in ${period})`, flaggedCount: 0, flaggedStudents: [] });
          }

          // Use only the Annexure-derived courses as mandatory list
          const normalizedYear = academicYear.replace(/[–—]/g, '-');
          const selYearStart = parseInt(normalizedYear.split('-')[0], 10);
          const currentYearLevel = selYearStart - batchStartYear + 1;
          if (currentYearLevel === 1) {
            specificM1 = annexureCodes;
            specificM2 = [];
          } else {
            specificM1 = [];
            specificM2 = annexureCodes;
          }
        }
      }

      // 4. Offload to Rust NAPI
      const params = {
        m1_courses: specificM1,
        m2_courses: specificM2,
        target_my_term: targetMyTerm,
        user_period: period || '',
        batch,
        specific_mode: specificMode
      };

      const resultsStr = await runFoundationCoreAudit(JSON.stringify(audits), JSON.stringify(params));
      const results = JSON.parse(resultsStr);

      let flaggedCount = 0;

      // 5. Upsert results
      if (results.length > 0) {
        for (let i = 0; i < results.length; i++) {
          const r = results[i];
          if (i % 50 === 0 || i === results.length - 1) {
            auditManager.updateProgress('FOUNDATION', batch, 10 + (i / results.length) * 90);
          }
          await FoundationCoreShortfall.upsert({
            student_id: r.student_id,
            student_name: r.student_name,
            batch,
            academic_year: academicYear,
            period: r.period,
            missing_courses: r.missing_courses,
            failed_courses: r.failed_courses
          });
          flaggedCount++;
        }
      }

      console.log(`[Foundation Core Audit] Finished. Flagged: ${flaggedCount}`);
      auditManager.updateProgress('FOUNDATION', batch, 100);

      // Socket update
      try {
        const { getIo } = require('../../../socket');
        const io = getIo();
        io.emit('auditUpdate', { type: 'FOUNDATION', batch, academicYear, period });
      } catch (e) { console.error('Socket emit failed', e); }

      res.json({ message: 'Foundation Core audit completed', flaggedCount, flaggedStudents: results });
    } catch (error) {
      console.error('[Foundation Core Audit] CRITICAL ERROR:', error);
      res.status(500).json({ message: 'Error triggering audit', error: error.message });
    } finally {
      if (isLocked) {
        auditManager.releaseLock('FOUNDATION', batch);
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

      const totalCount = await FoundationCoreShortfall.count({
        where,
        distinct: true,
        col: 'student_id'
      });
      const offset = (parseInt(page) - 1) * parseInt(limit);

      const rows = await FoundationCoreShortfall.findAll({
        where,
        order: [['student_id', 'ASC']],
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
      console.error('Error fetching Foundation audit data:', error);
      res.status(500).json({ message: 'Error fetching audit data', error: error.message });
    }
  },

  async getFlaggedStudents(req, res) {
    try {
      const { batch, academicYear, period } = req.query;
      const where = {};
      if (batch) where.batch = batch;
      if (academicYear) where.academic_year = academicYear;
      if (period) where.period = period;

      const students = await FoundationCoreShortfall.findAll({
        where,
        order: [['student_id', 'ASC']],
        raw: true,
      });

      res.json(students);
    } catch (error) {
      console.error('Error fetching flagged foundation core students:', error);
      res.status(500).json({ message: 'Error fetching flagged students', error: error.message });
    }
  },
};

module.exports = foundationCoreAuditingController;