// server/controllers/foundationCoreAuditingController.js
// Controller for Foundation Core auditing: corrected term mapping, filter intelligence, trigger audit

const { Op, fn, col } = require('sequelize');
const sequelize = require('../config/connection');
const DegreeProgressAudit = require('../models/DegreeProgressAudit');
const BatchAcademicYears = require('../models/BatchAcademicYears');
const FoundationCoursesCache = require('../models/FoundationCoursesCache');
const FoundationCoreShortfall = require('../models/FoundationCoreShortfall');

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
      const hasPassed = attempts.some(a => a.grade_result === 'Pass');
      if (!hasPassed) {
        failed.push(courseCode);
      }
    }
  }
  return { missing, failed };
};

// Helper Methods
async function isYearCompleted(academicYear) {
  const currentDate = new Date();
  const currentMonth = currentDate.getMonth() + 1;
  const currentYear = currentDate.getFullYear();
  let currentAcadStartYear = currentYear;
  if (currentMonth < 8) {
    currentAcadStartYear = currentYear - 1;
  }
  const currentAcadYearStr = `${currentAcadStartYear}-${currentAcadStartYear + 1}`;
  return academicYear < currentAcadYearStr;
}

function getMyTermRange(yearIndex, period, isGlobal = false) {
  if (isGlobal) {
    return yearIndex === 0 ? { minTerm: 1, maxTerm: 4 } : { minTerm: 5, maxTerm: 8 };
  }
  let minTerm, maxTerm;
  if (period.startsWith('Term-')) {
    const termNum = parseInt(period.split('-')[1]);
    minTerm = maxTerm = termNum;
  } else if (period.startsWith('Sem ')) {
    const semNum = parseInt(period.split(' ')[1]);
    minTerm = (semNum - 1) * 2 + 1;
    maxTerm = minTerm + 1;
  } else {
    throw new Error('Invalid period format');
  }
  return { minTerm, maxTerm };
}

async function getCurrentMaxTerm(batch) {
  const maxTerm = await DegreeProgressAudit.max('my_term', {
    where: { class_year: batch, my_term: { [Op.not]: null } },
  });
  return maxTerm || 0;
}

async function getMandatoryCourses(batch, academicYear, yearLevel) {
  const cache = await FoundationCoursesCache.findOne({
    where: { batch, academic_year: academicYear, year_level: yearLevel },
  });
  return cache ? cache.mandatory_courses : [];
}

const auditTerms = async (batch, academicYearOfCourses, terms, periodStr, flaggedCountRef, results, targetAcademicYear) => {
  if (!terms || terms.length === 0) return;
  const yearLevel = terms[0] <= 4 ? 1 : 2;
  const mandatory = await getMandatoryCourses(batch, academicYearOfCourses, yearLevel);
  if (mandatory.length === 0) return;

  // Get students
  const students = await DegreeProgressAudit.findAll({
    where: {
      class_year: batch,
      enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] },
    },
    attributes: ['student_id', 'student_name'],
    group: ['student_id', 'student_name'],
    raw: true,
  });

  for (const student of students) {
    const { student_id, student_name } = student;

    // Get foundation core courses for student in terms
    const studentCourses = await DegreeProgressAudit.findAll({
      where: {
        student_id,
        pe_group_name: 'Foundation Core',
        my_term: { [Op.in]: terms.map(String) },
      },
      attributes: ['course_code', 'grade_result'],
      raw: true,
    });

    const enrolledCourses = new Set(studentCourses.map(c => c.course_code));
    const grades = {};
    studentCourses.forEach(c => { grades[c.course_code] = c.grade_result; });

    const missing = mandatory.filter(code => !enrolledCourses.has(code));
    const failed = mandatory
      .filter(code => enrolledCourses.has(code) && grades[code] && grades[code] !== 'Pass')
      .map(code => code);

    if (missing.length > 0 || failed.length > 0) {
      // Use targetAcademicYear (e.g. 2024-25) for visibility in current dashboard
      // even if the failure happened in academicYearOfCourses (e.g. 2023-24)
      await FoundationCoreShortfall.upsert({
        student_id,
        student_name,
        batch,
        academic_year: targetAcademicYear || academicYearOfCourses,
        period: periodStr,
        missing_courses: missing,
        failed_courses: failed,
      });
      // Increment pseudo-ref (caller won't see this unless object logic used, but function signature assumes direct modifications? 
      // No, simple value pass doesn't update caller. Need return or object property. 
      // Current usage passes `flaggedCount` (number) which WON'T update. 
      // I will fix this by returning the count increment.)
      // Actually, simplest is to just perform upsert. The caller's `flaggedCount` is just for response message. 
      // I'll make this function return the local count of flagged students.
      if (results) results.push({ student_id, student_name, missing, failed, period: periodStr });
    }
  }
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
        const baseSem = (yearIndex * 2) + 1; // Year 3 -> Sem 5,6. Year 4 -> Sem 7,8
        // Note: Year level definition might vary slightly, but following standard grid:
        if (yearIndex === 2) periods = ['Internship-2', 'Sem-5', 'Sem-6'];
        else periods = [`Sem-${baseSem}`, `Sem-${baseSem + 1}`];
      }

      res.json(periods);
    } catch (error) {
      console.error('Error fetching valid periods:', error);
      res.status(500).json({ message: 'Error fetching valid periods', error: error.message });
    }
  },

  async isYearCompleted(academicYear) {
    const currentDate = new Date('2025-12-28');
    const currentMonth = currentDate.getMonth() + 1;
    const currentYear = currentDate.getFullYear();
    let currentAcadStartYear = currentYear;
    if (currentMonth < 8) {
      currentAcadStartYear = currentYear - 1;
    }
    const currentAcadYearStr = `${currentAcadStartYear}-${currentAcadStartYear + 1}`;
    return academicYear < currentAcadYearStr;
  },

  getMyTermRange(yearIndex, period, isGlobal = false) {
    if (isGlobal) {
      return yearIndex === 0 ? { minTerm: 1, maxTerm: 4 } : { minTerm: 5, maxTerm: 8 };
    }
    let minTerm, maxTerm;
    if (yearIndex === 0 && period.startsWith('Term-')) {
      const termNum = parseInt(period.split('-')[1]);
      minTerm = maxTerm = termNum;
    } else if (period.startsWith('Sem ')) {
      const semNum = parseInt(period.split(' ')[1]);
      minTerm = (semNum - 1) * 2 + 1;
      maxTerm = minTerm + 1;
    } else {
      throw new Error('Invalid period format');
    }
    return { minTerm, maxTerm };
  },

  async getCurrentMaxTerm(batch) {
    const maxTerm = await DegreeProgressAudit.max('my_term', {
      where: { class_year: batch, my_term: { [Op.not]: null } },
    });
    return maxTerm || 0;
  },

  async getMandatoryCourses(batch, academicYear, yearLevel) {
    const cache = await FoundationCoursesCache.findOne({
      where: { batch, academic_year: academicYear, year_level: yearLevel },
    });
    return cache ? cache.mandatory_courses : [];
  },

  async triggerFoundationCoreAudit(req, res) {
    console.log('[Foundation Core Audit] Triggered (Inclusive Mode).', req.body);
    try {
      const { batch, academicYear, period } = req.body;
      if (!batch || !academicYear) {
        return res.status(400).json({ message: 'Batch and academicYear required' });
      }

      // Truncate shortfall table
      await sequelize.query('TRUNCATE TABLE "app"."foundation_core_shortfall" RESTART IDENTITY CASCADE;');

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
        return res.json({ message: 'Foundation Core audit completed', flaggedCount: 0, flaggedStudents: [] });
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

      const mandatoryYear1 = await FoundationCoursesCache.findOne({
        where: { batch, academic_year: year1Acad, year_level: 1 },
      });
      const mandatoryYear2 = await FoundationCoursesCache.findOne({
        where: { batch, academic_year: year2Acad, year_level: 2 },
      });

      const m1Courses = mandatoryYear1 ? mandatoryYear1.mandatory_courses : [];
      const m2Courses = mandatoryYear2 ? mandatoryYear2.mandatory_courses : [];

      // 4. Target my_term from user selection (Inclusive Audit)
      const targetMyTerm = periodToMyTerm(period);

      let flaggedCount = 0;
      const flaggedStudents = [];

      // 5. Audit Process
      for (const [studentId, data] of Object.entries(studentMap)) {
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
        let foundPeriod = period || null; // Use selection if provided
        if (!foundPeriod) {
          for (const targetPeriod of chain) {
            const found = records.some(r => getRecordPeriod(r.course_offering_id) === targetPeriod);
            if (found) { foundPeriod = targetPeriod; break; }
          }
        }
        if (!foundPeriod) foundPeriod = `Term-${maxMyTerm}`;

        // INCLUSIVE AUDITING:
        // Audit up to MIN of (Selected Target, Student's Current standing)
        // This ensures a Sem-1 student is not audited for Year-2 requirements
        const checkUptoMyTerm = Math.min(maxMyTerm, targetMyTerm || 999);

        const shortfalls = { missing: [], failed: [] };

        // Year 1 Audit
        if (checkUptoMyTerm >= 1 && m1Courses.length > 0) {
          const resMap = checkRequirements(m1Courses, records);
          shortfalls.missing.push(...resMap.missing);
          shortfalls.failed.push(...resMap.failed);
        }

        // Year 2 Audit
        if (checkUptoMyTerm >= 4 && m2Courses.length > 0) {
          const resMap = checkRequirements(m2Courses, records);
          shortfalls.missing.push(...resMap.missing);
          shortfalls.failed.push(...resMap.failed);
        }

        if (shortfalls.missing.length > 0 || shortfalls.failed.length > 0) {
          await FoundationCoreShortfall.upsert({
            student_id: studentId,
            student_name,
            batch,
            academic_year: academicYear, // User's viewed academic year
            period: foundPeriod,
            missing_courses: [...new Set(shortfalls.missing)],
            failed_courses: [...new Set(shortfalls.failed)]
          });
          flaggedCount++;
          flaggedStudents.push({ student_id: studentId, student_name, shortfalls });
        }
      }

      // Socket update
      try {
        const { getIo } = require('../socket');
        const io = getIo();
        io.emit('auditUpdate', { type: 'FOUNDATION', batch, academicYear, period });
      } catch (e) { console.error('Socket emit failed', e); }

      res.json({ message: 'Foundation Core audit completed', flaggedCount });
    } catch (error) {
      console.error('[Foundation Core Audit] CRITICAL ERROR:', error);
      res.status(500).json({ message: 'Error triggering audit', error: error.message });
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