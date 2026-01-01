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
  const currentDate = new Date(); // Use real current date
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

const auditUgYear = async (batch, academicYearOfCourses, yearLevel, periodStr, terms, studentMap) => {
  const mandatory = await getMandatoryCourses(batch, academicYearOfCourses, yearLevel, 'UG');
  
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
        pe_group_name: 'Experiential Learning Programs',
        // Note: For UG, we check all terms up to the current year level for the cumulative check
      },
      attributes: ['course_code', 'grade_result'],
      raw: true,
    });
    
    // Group grades by code to handle multiple attempts
    const courseGrades = {};
    studentCourses.forEach(c => {
      if (!courseGrades[c.course_code]) courseGrades[c.course_code] = new Set();
      courseGrades[c.course_code].add(c.grade_result);
    });

    const passedCodes = new Set();
    const enrolledCodes = new Set();
    const failedCodes = new Set();

    for (const [code, grades] of Object.entries(courseGrades)) {
      if (grades.has('Pass')) passedCodes.add(code);
      else if (grades.has(null)) enrolledCodes.add(code);
      else failedCodes.add(code);
    }

    const allPotential = new Set([...passedCodes, ...enrolledCodes]);

    // Count Requirement: At YearLevel N, we expect at least N unique passed/enrolled courses
    if (allPotential.size < yearLevel) {
      if (!studentMap.has(student_id)) {
        studentMap.set(student_id, {
           student_name,
           missing_programs: [],
           failed_programs: [],
        });
      }
      const data = studentMap.get(student_id);
      
      // Identify specific missing programs from the standard list as a guide
      for (let i = 1; i <= yearLevel; i++) {
        const targetCode = UG_PROGRAMS[i];
        if (!allPotential.has(targetCode)) {
           data.missing_programs.push(targetCode);
        }
      }
      // Add failed ones that are and aren't substituted
      failedCodes.forEach(code => data.failed_programs.push(code));
    }
  }
};

const auditPgYear = async (batch, academicYearOfCourses, yearLevel, periodStr, terms, studentMap) => {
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
        pe_group_name: 'Experiential Learning Programs',
        my_term: { [Op.in]: terms.map(String) },
      },
      attributes: ['course_code', 'grade_result'],
      raw: true,
    });
    
    const courseGrades = {};
    studentCourses.forEach(c => {
        if (!courseGrades[c.course_code]) courseGrades[c.course_code] = new Set();
        courseGrades[c.course_code].add(c.grade_result);
    });

    const missing = mandatory.filter(code => {
        const grades = courseGrades[code];
        return !grades; // Not even found
    });

    const failed = mandatory.filter(code => {
        const grades = courseGrades[code];
        if (!grades) return false;
        return !grades.has('Pass') && !grades.has(null); // Found but no Pass and not enrolled
    });

    if (missing.length > 0 || failed.length > 0) {
      if (!studentMap.has(student_id)) {
        studentMap.set(student_id, {
           student_name,
           missing_programs: [],
           failed_programs: [],
        });
      }
      const data = studentMap.get(student_id);
      data.missing_programs.push(...missing);
      data.failed_programs.push(...failed);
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

      const isUg = batch.startsWith('UG') || batch.startsWith('BDES');
      const isPg = batch.startsWith('PG');
      if (!isUg && !isPg) return res.status(400).json({ message: 'Batch must start with UG, PG, or BDES' });

      // Aggregation Map: student_id -> { student_name, missing_programs[], failed_programs[] }
      const studentMap = new Map();

      // Inclusive Loop: Audit from Batch Start Year UP TO Selected Year
      for (let y = batchStartYear; y <= selectedYearStart; y++) {
         const loopYearStr = `${y}-${y + 1}`;
         console.log(`[Experiential Audit] Checking range: ${loopYearStr}...`);

         const yearCompleted = await isYearCompleted(loopYearStr);
         const yearLevel = y - batchStartYear + 1;
         
         if (yearCompleted) {
            console.log(`[Experiential Audit] Year ${yearLevel} (${loopYearStr}) Completed. Auditing...`);
            const periodStr = `Year-${yearLevel}`;
            
            if (isUg) {
               const terms = (yearLevel === 1 ? [1,2,3,4] : [5,6,7,8]);
               await auditUgYear(batch, loopYearStr, yearLevel, periodStr, terms, studentMap);
            } else {
               // PG Terms: Year 1: (1,2,3,4), Year 2: (5,6,7)
               const terms = (yearLevel === 1 ? [1,2,3,4] : [5,6,7]);
               await auditPgYear(batch, loopYearStr, yearLevel, periodStr, terms, studentMap);
            }
         } else {
            // Both UG and PG now wait for year completion as per user's "also use isYearCompleted" request
            console.log(`[Experiential Audit] Year ${yearLevel} (${loopYearStr}) In-Progress. Skipping Audit.`);
         }
      }

      // Persist Aggregated Data
      let flaggedCount = 0;
      const results = [];

      for (const [student_id, data] of studentMap.entries()) {
        const uniqueMissing = [...new Set(data.missing_programs)];
        const uniqueFailed = [...new Set(data.failed_programs)];

        if (uniqueMissing.length > 0 || uniqueFailed.length > 0) {
          await ExperientialLearningShortfall.upsert({
            student_id,
            student_name: data.student_name,
            batch,
            academic_year: normalizedYear,
            year_level: 0, // General status
            batch_type: isUg ? 'UG' : 'PG',
            missing_programs: uniqueMissing,
            failed_programs: uniqueFailed,
            audit_date: new Date()
          });
          flaggedCount++;
          results.push({ student_id, student_name: data.student_name, missing: uniqueMissing, failed: uniqueFailed });
        }
      }

      console.log(`[Experiential Audit] Finished. Aggregated Flagged: ${flaggedCount}`);
      if (flaggedCount === 0) console.log(`[Experiential Audit] Result: 0 shortfalls found.`);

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