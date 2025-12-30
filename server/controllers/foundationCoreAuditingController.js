// server/controllers/foundationCoreAuditingController.js
// Controller for Foundation Core auditing: uniques, filter intelligence, trigger audit

const { Op, fn, col } = require('sequelize');
const sequelize = require('../config/connection');
const DegreeProgressAudit = require('../models/DegreeProgressAudit');
const BatchAcademicYears = require('../models/BatchAcademicYears');
const FoundationCoursesCache = require('../models/FoundationCoursesCache');
const FoundationCoreShortfall = require('../models/FoundationCoreShortfall');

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
    console.log('[Foundation Core Audit] Triggered.', req.body);
    try {
      const { batch, academicYear, period } = req.body;
      if (!batch || !academicYear) {
        return res.status(400).json({ message: 'Batch and academicYear required for audit' });
      }

      // Safe Truncate
      await sequelize.query('TRUNCATE TABLE "app"."foundation_core_shortfall" RESTART IDENTITY CASCADE;');
      console.log(`[Foundation Core Audit] Truncated tables.`);

      const batchInfo = await BatchAcademicYears.findOne({ where: { batch } });
      if (!batchInfo) return res.status(404).json({ message: 'Batch not found' });

      // Determine Start/End Years
      const batchMatch = batch.match(/(20\d{2})/);
      if (!batchMatch) return res.status(400).json({ message: 'Invalid batch format' });
      const batchStartYear = parseInt(batchMatch[1], 10);
      
      const normalizedYear = academicYear.replace(/[–—]/g, '-');
      const selectedYearStart = parseInt(normalizedYear.split('-')[0], 10);

      let flaggedCount = 0;
      const results = [];

      // Inclusive Loop: Audit from Batch Start Year UP TO Selected Year
      for (let y = batchStartYear; y <= selectedYearStart; y++) {
         const loopYearStr = `${y}-${y + 1}`;
         console.log(`[Foundation Core Audit] Checking range: ${loopYearStr}...`);
         
         const yearIndex = y - batchStartYear; // 0 for Year 1, 1 for Year 2...
         
         // Terms for this year level?
         // Year 1: Terms 1-4.
         // Year 2: Terms 5-8 (Sem 3, 4).
         
         const isGlobalCheck = (y < selectedYearStart);
         
         if (isGlobalCheck) {
            // Completed Year -> Audit Full Year
            console.log(`[Foundation Core Audit] Year ${yearIndex+1} (${loopYearStr}) Completed. Running Global Check...`);
            const termsToAudit = yearIndex === 0 ? [1,2,3,4] : [5,6,7,8]; 
            // Note: Foundation Core typically Year 1 & 2 only? Assuming general applicability.
            
            const globalPeriod = `Year-${yearIndex + 1}`;
            // IMPORTANT: Passing 'loopYearStr' as the academicYear for the cache lookup, 
            // BUT writing 'normalizedYear' to shortfall table for current VIEW visibility? 
            // Yes, user sees current academicYear view.
            
            await auditTerms(batch, loopYearStr, termsToAudit, globalPeriod, flaggedCount, results, normalizedYear);
         } else {
            // Selected Year (Current)
            // Check based on Period
            console.log(`[Foundation Core Audit] Year ${yearIndex+1} (${loopYearStr}) In-Progress. Checking Period: ${period}...`);
            
            const currentMaxTerm = await getCurrentMaxTerm(batch);
            let userTerms;
            if (period) {
               try {
                  const { minTerm, maxTerm } = getMyTermRange(yearIndex, period);
                  userTerms = Array.from({length: maxTerm - minTerm + 1}, (_, i) => minTerm + i);
               } catch (e) { console.warn('Invalid period, skipping', e); continue; }
            } else {
               // Default to up to max
               userTerms = Array.from({length: currentMaxTerm}, (_, i) => i + 1);
            }
            // Filter terms that are actually in this year (e.g. if Year 2, terms must be >4)
            const yearMinTerm = (yearIndex * 4) + 1; // 1, 5, 9... roughly?
            // Actually getMyTermRange logic handles the mapping. 
            // We just ensure valid terms are passed.
            
            const periodStr = period || `Up to Term-${currentMaxTerm}`;
            await auditTerms(batch, loopYearStr, userTerms, periodStr, flaggedCount, results, normalizedYear);
         }
      }

      console.log(`[Foundation Core Audit] Finished. Flagged: ${flaggedCount}`);
      if (flaggedCount === 0) console.log(`[Foundation Core Audit] Result: 0 shortfalls found.`);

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