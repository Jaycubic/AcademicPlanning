// server/controllers/experientialLearningAuditingController.js
// Controller for Experiential Learning auditing: uniques, filter intelligence, trigger audit

const { Op, fn, col } = require('sequelize');
const sequelize = require('../config/connection');
const DegreeProgressAudit = require('../models/DegreeProgressAudit');
const BatchAcademicYears = require('../models/BatchAcademicYears');
const PgExperientialCoursesCache = require('../models/PgExperientialCoursesCache');
const ExperientialLearningShortfall = require('../models/ExperientialLearningShortfall');

// Fixed UG programs per year
const UG_PROGRAMS = {
  1: 'DAPG101',  // Year 1
  2: 'DIPG203',  // Year 2
  3: 'INTS285',  // Year 3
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

function getMaxYearLevel(batchInfo, academicYear) {
  const validYears = batchInfo.valid_academic_years;
  const yearIndex = validYears.indexOf(academicYear);
  return Math.min(yearIndex + 1, validYears.length);  // Up to current year
}

async function getCurrentMaxTerm(batch) {
  const maxTerm = await DegreeProgressAudit.max('my_term', {
    where: { class_year: batch, my_term: { [Op.not]: null } },
  });
  return maxTerm || 0;
}

async function getMandatoryPgCourses(batch, academicYear, yearLevel) {
  const cache = await PgExperientialCoursesCache.findOne({
    where: { batch, academic_year: academicYear, year_level: yearLevel },
  });
  return cache ? cache.mandatory_courses : [];
}

// New helper function to get mandatory courses for both UG and PG
async function getMandatoryCourses(batch, academicYear, yearLevel, batchType) {
  if (batchType === 'UG') {
    const programCode = UG_PROGRAMS[yearLevel];
    return programCode ? [programCode] : [];
  } else if (batchType === 'PG') {
    const cache = await PgExperientialCoursesCache.findOne({
      where: { batch, academic_year: academicYear, year_level: yearLevel },
    });
    return cache ? cache.mandatory_courses : [];
  }
  return [];
}

const auditUgYear = async (batch, academicYearOfCourses, yearLevel, periodStr, terms, flaggedCountRef, results, targetAcademicYear) => {
  const mandatory = await getMandatoryCourses(batch, academicYearOfCourses, yearLevel, 'UG');
  if (mandatory.length === 0) return;

  const students = await DegreeProgressAudit.findAll({
    where: { class_year: batch, enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] } },
    attributes: ['student_id', 'student_name'],
    group: ['student_id', 'student_name'],
    raw: true,
  });

  for (const student of students) {
    const { student_id, student_name } = student;
    const studentCourses = await DegreeProgressAudit.findAll({
      where: {
        student_id,
        pe_group_name: 'Experiential Learning Courses',
        my_term: { [Op.in]: terms.map(String) },
      },
      attributes: ['course_code', 'grade_result'],
      raw: true,
    });
    
    // Check missing/failed
    const enrolledCourses = new Set(studentCourses.map(c => c.course_code));
    const grades = {};
    studentCourses.forEach(c => grades[c.course_code] = c.grade_result);

    const missing = mandatory.filter(code => !enrolledCourses.has(code));
    const failed = mandatory.filter(code => enrolledCourses.has(code) && grades[code] !== 'Pass');

    if (missing.length > 0 || failed.length > 0) {
      await ExperientialLearningShortfall.upsert({
        student_id,
        student_name,
        batch,
        academic_year: targetAcademicYear || academicYearOfCourses,
        year_level: yearLevel,
        batch_type: 'UG',
        period: periodStr,
        missing_programs: missing, // Updated field name
        failed_programs: failed,   // Updated field name
      });
      if (results) results.push({ student_id, student_name, missing, failed, period: periodStr });
    }
  }
};

const auditPgYear = async (batch, academicYearOfCourses, yearLevel, periodStr, terms, flaggedCountRef, results, targetAcademicYear) => {
   // Same logic for PG
  const mandatory = await getMandatoryCourses(batch, academicYearOfCourses, yearLevel, 'PG');
  if (mandatory.length === 0) return;

  const students = await DegreeProgressAudit.findAll({
    where: { class_year: batch, enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] } },
    attributes: ['student_id', 'student_name'],
    group: ['student_id', 'student_name'],
    raw: true,
  });

  for (const student of students) {
    const { student_id, student_name } = student;
    const studentCourses = await DegreeProgressAudit.findAll({
      where: {
        student_id,
        pe_group_name: 'Experiential Learning Courses',
        my_term: { [Op.in]: terms.map(String) },
      },
      attributes: ['course_code', 'grade_result'],
      raw: true,
    });
    
    const enrolledCourses = new Set(studentCourses.map(c => c.course_code));
    const grades = {};
    studentCourses.forEach(c => grades[c.course_code] = c.grade_result);

    const missing = mandatory.filter(code => !enrolledCourses.has(code));
    const failed = mandatory.filter(code => enrolledCourses.has(code) && grades[code] !== 'Pass');

    if (missing.length > 0 || failed.length > 0) {
      await ExperientialLearningShortfall.upsert({
        student_id,
        student_name,
        batch,
        academic_year: targetAcademicYear || academicYearOfCourses,
        year_level: yearLevel,
        batch_type: 'PG',
        period: periodStr,
        missing_programs: missing,
        failed_programs: failed,
      });
      if (results) results.push({ student_id, student_name, missing, failed, period: periodStr });
    }
  }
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

      // For experiential, terms don't matter for UG; for PG, show but ignore in audit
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

  getMaxYearLevel(batchInfo, academicYear) {
    const validYears = batchInfo.valid_academic_years;
    const yearIndex = validYears.indexOf(academicYear);
    return Math.min(yearIndex + 1, validYears.length);  // Up to current year
  },

  async getCurrentMaxTerm(batch) {
    const maxTerm = await DegreeProgressAudit.max('my_term', {
      where: { class_year: batch, my_term: { [Op.not]: null } },
    });
    return maxTerm || 0;
  },

  async getMandatoryPgCourses(batch, academicYear, yearLevel) {
    const cache = await PgExperientialCoursesCache.findOne({
      where: { batch, academic_year: academicYear, year_level: yearLevel },
    });
    return cache ? cache.mandatory_courses : [];
  },

  async triggerExperientialLearningAudit(req, res) {
    console.log('[Experiential Audit] Triggered.', req.body);
    try {
      const { batch, academicYear, period } = req.body;
      if (!batch || !academicYear) {
        return res.status(400).json({ message: 'Batch and academicYear required for audit' });
      }

      // Safe Truncate
      await sequelize.query('TRUNCATE TABLE "app"."experiential_learning_shortfall" RESTART IDENTITY CASCADE;');
      console.log(`[Experiential Audit] Truncated tables.`);

      const batchInfo = await BatchAcademicYears.findOne({ where: { batch } });
      if (!batchInfo) return res.status(404).json({ message: 'Batch not found' });

      // Determine Start/End Years
      const batchMatch = batch.match(/(20\d{2})/);
      if (!batchMatch) return res.status(400).json({ message: 'Invalid batch format' });
      const batchStartYear = parseInt(batchMatch[1], 10);
      
      const normalizedYear = academicYear.replace(/[–—]/g, '-');
      const selectedYearStart = parseInt(normalizedYear.split('-')[0], 10);

      const isUg = batch.startsWith('UG');
      const isPg = batch.startsWith('PG');
      if (!isUg && !isPg) return res.status(400).json({ message: 'Batch must start with UG or PG' });

      let flaggedCount = 0;
      const results = [];

      // Inclusive Loop: Audit from Batch Start Year UP TO Selected Year
      for (let y = batchStartYear; y <= selectedYearStart; y++) {
         const loopYearStr = `${y}-${y + 1}`;
         console.log(`[Experiential Audit] Checking range: ${loopYearStr}...`);

         // Calculate year level (Year 1, Year 2...)
         const yearLevel = y - batchStartYear + 1;
         
         const isGlobalCheck = (y < selectedYearStart);
         const periodStr = isGlobalCheck ? `Year-${yearLevel}` : (period || `Up to Current`);
         
         // Terms logic
         const terms = isUg ? (yearLevel === 1 ? [1,2,3,4] : [5,6,7,8]) : [1,2,3,4]; // PG implies 2 years? Adjust if needed. default experiential maps.
         
         if (isGlobalCheck) {
            // Completed Year
            console.log(`[Experiential Audit] Year ${yearLevel} (${loopYearStr}) Completed.`);
            if (isUg) {
               await auditUgYear(batch, loopYearStr, yearLevel, periodStr, terms, flaggedCount, results, normalizedYear);
            } else {
               await auditPgYear(batch, loopYearStr, yearLevel, periodStr, terms, flaggedCount, results, normalizedYear);
            }
         } else {
            // Selected Year (Current)
            console.log(`[Experiential Audit] Year ${yearLevel} (${loopYearStr}) In-Progress. Checking...`);
            const currentMaxTerm = await getCurrentMaxTerm(batch);
            
            // Limit terms to what's available
            const availableTerms = terms.filter(t => t <= currentMaxTerm);
            
            if (availableTerms.length > 0) {
               if (isUg) {
                 await auditUgYear(batch, loopYearStr, yearLevel, periodStr, availableTerms, flaggedCount, results, normalizedYear);
               } else {
                 await auditPgYear(batch, loopYearStr, yearLevel, periodStr, availableTerms, flaggedCount, results, normalizedYear);
               }
            } else {
               console.log(`[Experiential Audit] No terms available yet for Year ${yearLevel}.`);
            }
         }
      }

      console.log(`[Experiential Audit] Finished. Flagged: ${flaggedCount}`);
      if (flaggedCount === 0) console.log(`[Experiential Audit] Result: 0 shortfalls found.`);

      // Socket update


      // Socket update
      try {
        const { getIo } = require('../socket');
        const io = getIo();
        io.emit('auditUpdate', { type: 'EXPERIENTIAL', batch, academicYear, period });
      } catch (e) { console.error('Socket emit failed', e); }

      res.json({ message: 'Experiential Learning audit completed', flaggedCount, flaggedStudents: results });
    } catch (error) {
      console.error('Error triggering experiential learning audit:', error);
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