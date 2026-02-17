// server/controllers/foundationCoreAuditingController.js
// Controller for Foundation Core auditing: corrected term mapping, filter intelligence, trigger audit

const { Op, fn, col } = require('sequelize');
const sequelize = require('../config/connection');
const DegreeProgressAudit = require('../models/DegreeProgressAudit');
const BatchAcademicYears = require('../models/BatchAcademicYears');
const FoundationCoursesCache = require('../models/FoundationCoursesCache');
const FoundationCoreShortfall = require('../models/FoundationCoreShortfall');
const { getAuditManager } = require('../utils/AuditManager');

// Regex to parse period from course_offering_id (e.g., UGSEM4C -> SEM 4, UGTERM2AA -> TERM 2)
const periodRegex = /(TERM|SEM)(\d+)/i;

// Helper: Get BDES/UGDES variants
function getBatchVariants(batch) {
  if (!batch) return [];
  const variants = [batch];
  if (batch.startsWith('BDES')) {
    variants.push(batch.replace('BDES', 'UGDES'));
  } else if (batch.startsWith('UGDES')) {
    variants.push(batch.replace('UGDES', 'BDES'));
  }
  return [...new Set(variants)];
}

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
        const hasFailed = attempts.some(a =>
          a.grade_result && a.grade_result.trim().toLowerCase() === 'fail'
        );
        if (hasFailed) {
          failed.push(courseCode);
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
  // Use Helper to get variants
  const variants = getBatchVariants(studentBatch);

  // Fetch relevant entries
  const cacheEntries = await FoundationCoursesCache.findAll({
    where: { academic_year: academicYear, year_level: yearLevel }
  });

  // Match against comma-separated list using ANY variant
  const match = cacheEntries.find(entry => {
    const batchList = entry.batch.split(',').map(b => b.trim());
    return batchList.some(b => variants.includes(b));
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

      const variants = getBatchVariants(batch);
      const batchInfo = await BatchAcademicYears.findOne({ where: { batch: { [Op.in]: variants } } });
      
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

      const variants = getBatchVariants(batch);
      const batchInfo = await BatchAcademicYears.findOne({ where: { batch: { [Op.in]: variants } } });
      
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
    console.log('[Foundation Core Audit] Triggered (Inclusive Mode).', req.body);
    const { batch, academicYear, period } = req.body;
    if (!batch || !academicYear) {
      return res.status(400).json({ message: 'Batch and academicYear required' });
    }

    const auditManager = getAuditManager();
    let isLocked = false;

    try {
      if (!auditManager.acquireLock('FOUNDATION', batch)) {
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
          enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] },
        },
        attributes: ['student_id', 'student_name', 'course_code', 'course_offering_id', 'grade_result', 'my_term', 'pe_group_name'],
        raw: true
      });

      if (audits.length === 0) {
        return res.json({ message: 'Foundation Core audit completed', flaggedCount: 0 });
      }

      // 2. Group by student & find current status
      const studentMap = {};
      for (const record of audits) {
        if (!studentMap[record.student_id]) {
          studentMap[record.student_id] = {
            student_name: record.student_name,
            records: [],
            maxMyTerm: 0,
          };
        }
        studentMap[record.student_id].records.push(record);
        const termVal = parseInt(record.my_term ? record.my_term.toString().replace(/\D/g, '') : '0');
        if (!isNaN(termVal) && termVal > studentMap[record.student_id].maxMyTerm) {
          studentMap[record.student_id].maxMyTerm = termVal;
        }
      }

      // 3. Preparation: Mandatory course cache lookups
      const batchMatch = batch.match(/(20\d{2})/);
      const batchStartYear = parseInt(batchMatch[1], 10);
      const year1Acad = `${batchStartYear}-${batchStartYear + 1}`;
      const year2Acad = `${batchStartYear + 1}-${batchStartYear + 2}`;

      const m1Courses = await findMandatoryCourses(batch, year1Acad, 1);
      const m2Courses = await findMandatoryCourses(batch, year2Acad, 2);

      console.log(`[Foundation Core Audit] Loaded mandatory - Y1: ${m1Courses.length}, Y2: ${m2Courses.length} for batch ${batch}`);

      // 4. Target my_term from user selection (Inclusive Audit)
      const targetMyTerm = period ? periodToMyTerm(period) : 999;

      let flaggedCount = 0;
      const results = [];

      const studentEntries = Object.entries(studentMap);
      const totalStudents = studentEntries.length;

      // 5. Audit Process
      for (let i = 0; i < totalStudents; i++) {
        const [studentId, data] = studentEntries[i];
        if (i % 50 === 0 || i === totalStudents - 1) {
          auditManager.updateProgress('FOUNDATION', batch, 10 + (i / totalStudents) * 90);
        }
        const { student_name, records, maxMyTerm } = data;

        // Current status chain for labeling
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
            chain = [`Sem-${maxMyTerm}`, `Sem-${maxMyTerm - 1}`];
            break;
        }

        // Determine current standing period label
        let foundPeriod = period || null;
        if (!foundPeriod) {
          for (const targetPeriod of chain) {
            const found = records.some(r => getRecordPeriod(r.course_offering_id) === targetPeriod);
            if (found) { foundPeriod = targetPeriod; break; }
          }
        }
        if (!foundPeriod) foundPeriod = `Term-${maxMyTerm}`;

        // Audit up to MIN of (Selected Target, Student's Current standing)
        const checkUptoMyTerm = Math.min(maxMyTerm, targetMyTerm);

        const shortfalls = { missing: [], failed: [] };

        // --- STEP 1: MANDATORY CURRICULUM CHECK (Existence) ---
        // Check for courses that MUST exist based on batch curriculum
        if (checkUptoMyTerm >= 1 && m1Courses.length > 0) {
          const resMap = checkRequirements(m1Courses, records);
          shortfalls.missing.push(...resMap.missing);
          shortfalls.failed.push(...resMap.failed);
        }

        if (checkUptoMyTerm >= 4 && m2Courses.length > 0) {
          const resMap = checkRequirements(m2Courses, records);
          shortfalls.missing.push(...resMap.missing);
          shortfalls.failed.push(...resMap.failed);
        }

        // --- STEP 2: GLOBAL 'FOUNDATION CORE' FAIL CHECK (Precision) ---
        // Scans ALL records tagged as 'Foundation Core' for this student.
        // Flags ANY course code that was attempted but never passed.
        const foundationRecords = records.filter(r =>
          r.pe_group_name &&
          r.pe_group_name.trim().toLowerCase() === 'foundation core'
        );

        const courseByCode = {}; // { code: { passed: bool, failed: bool } }
        for (const r of foundationRecords) {
          const code = r.course_code;
          const grade = (r.grade_result || '').trim().toLowerCase();
          const isPass = grade === 'pass';
          const isFail = grade === 'fail';

          if (!courseByCode[code]) {
            courseByCode[code] = { passed: false, failed: false };
          }
          if (isPass) courseByCode[code].passed = true;
          if (isFail) courseByCode[code].failed = true;
        }

        for (const [code, status] of Object.entries(courseByCode)) {
          // Only flag as failed if they have an explicit 'Fail' AND never passed it.
          // This excludes currently enrolled (null/undefined) and in-progress.
          if (status.failed && !status.passed) {
            shortfalls.failed.push(code);
          }
        }

        // Deduplicate and cleanup
        const uniqueMissing = [...new Set(shortfalls.missing)];
        const uniqueFailed = [...new Set(shortfalls.failed)];

        if (uniqueMissing.length > 0 || uniqueFailed.length > 0) {
          await FoundationCoreShortfall.upsert({
            student_id: studentId,
            student_name,
            batch,
            academic_year: academicYear,
            period: foundPeriod,
            missing_courses: uniqueMissing,
            failed_courses: uniqueFailed
          });
          flaggedCount++;
          results.push({ student_id: studentId, student_name, details: `Missing: ${uniqueMissing.join(', ')}. Failed: ${uniqueFailed.join(', ')}` });
        }
      }

      console.log(`[Foundation Core Audit] Finished. Flagged: ${flaggedCount}`);
      auditManager.updateProgress('FOUNDATION', batch, 100);

      // Socket update
      try {
        const { getIo } = require('../socket');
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
        order: [['student_name', 'ASC']],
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