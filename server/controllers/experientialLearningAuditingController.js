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
    try {
      const { batch, academicYear, period } = req.body;
      if (!batch || !academicYear) {
        return res.status(400).json({ message: 'Batch and academicYear required for audit' });
      }

      // Safe Truncate: Clear existing records for this scope
      await ExperientialLearningShortfall.destroy({ where: { batch, academic_year: academicYear } });

      const batchInfo = await BatchAcademicYears.findOne({ where: { batch } });
      if (!batchInfo) return res.status(404).json({ message: 'Batch not found' });

      const validYears = batchInfo.valid_academic_years;
      const yearIndex = validYears.indexOf(academicYear);
      if (yearIndex === -1) return res.status(400).json({ message: 'Invalid academic year for batch' });

      const isUg = batch.startsWith('UG');
      const isPg = batch.startsWith('PG');
      if (!isUg && !isPg) return res.status(400).json({ message: 'Batch must start with UG or PG' });

      const completed = await isYearCompleted(academicYear);
      const currentMaxTerm = await getCurrentMaxTerm(batch);
      const maxYearLevel = getMaxYearLevel(batchInfo, academicYear);
      let flaggedCount = 0;
      const results = [];

      // Determine years to audit (cumulative up to current)
      const yearsToAudit = Array.from({ length: maxYearLevel }, (_, i) => i + 1);

      for (const yearLevel of yearsToAudit) {
        let periodStr = `Year-${yearLevel}`;
        let terms = yearLevel === 1 ? [1,2,3,4] : [5,6,7,8];

        if (!completed) {
          // For ongoing, limit to current term
          const availableTerms = terms.filter(t => t <= currentMaxTerm);
          if (availableTerms.length === 0) continue;
          periodStr = `Up to Term-${currentMaxTerm} in Year-${yearLevel}`;
          terms = availableTerms;
        }

        if (isUg) {
          await auditUgYear(batch, academicYear, yearLevel, periodStr, terms, flaggedCount, results);
        } else if (isPg) {
          await auditPgYear(batch, academicYear, yearLevel, periodStr, terms, flaggedCount, results);
        }
      }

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

const auditUgYear = async (batch, academicYear, yearLevel, periodStr, terms, flaggedCount, results) => {
    const programCode = UG_PROGRAMS[yearLevel];
    if (!programCode) return;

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

      // Check for program in terms
      const studentProgram = await DegreeProgressAudit.findOne({
        where: {
          student_id,
          pe_group_name: 'Experiential Learning Programs',
          course_code: programCode,
          my_term: { [Op.in]: terms },
        },
        attributes: ['grade_result'],
        raw: true,
      });

      const hasProgram = !!studentProgram;
      const isPass = studentProgram && studentProgram.grade_result === 'Pass';

      if (!hasProgram || !isPass) {
        // Only upsert failures/missing
        await ExperientialLearningShortfall.upsert({
          student_id,
          student_name,
          batch,
          academic_year: academicYear,
          year_level,
          batch_type: 'UG',
          missing_programs: !hasProgram ? [programCode] : [],
          failed_programs: hasProgram && !isPass ? [programCode] : [],
        });
        
        // Note: For counts, we might modify flaggedCount by passed ref or return it.
        // But since we are clearing at start, checking DB count at end is safer for API response?
        // Or just increment locally as done here.
        // Since we are iterating *all* students, local increment works.
      }
      // No explicit destroy needed here since we wiped the table for this batch+year at start.
      // We only insert if shortfall found.
    }
  };

  const auditPgYear = async (batch, academicYear, yearLevel, periodStr, terms, flaggedCount, results) => {
    const mandatory = await getMandatoryPgCourses(batch, academicYear, yearLevel);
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

      // Get experiential courses for student in terms
      const studentCourses = await DegreeProgressAudit.findAll({
        where: {
          student_id,
          pe_group_name: 'Experiential Learning Programs',
          my_term: { [Op.in]: terms },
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
        await ExperientialLearningShortfall.upsert({
          student_id,
          student_name,
          batch,
          academic_year: academicYear,
          year_level,
          batch_type: 'PG',
          missing_programs: missing,
          failed_programs: failed,
        });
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

      const totalCount = await ExperientialLearningShortfall.count({ where });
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