// server/controllers/sportsAuditingController.js
// Controller for Sports auditing: determine global vs per-term based on year completion

const { Op, fn, col } = require('sequelize');
const sequelize = require('../config/connection');
const DegreeProgressAudit = require('../models/DegreeProgressAudit');
const BatchAcademicYears = require('../models/BatchAcademicYears');
const SportsShortfall = require('../models/SportsShortfall');

const sportsAuditingController = {
  // Reuse getUniqueBatches, getValidAcademicYears, getValidPeriods from previous controllers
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

      // Inclusive: if user selects a year, include all prior
      // But for dropdown, return all valid
      res.json(batchInfo.valid_academic_years);
    } catch (error) {
      console.error('Error fetching valid academic years:', error);
      res.status(500).json({ message: 'Error fetching valid academic years', error: error.message });
    }
  },

  async getValidPeriods(req, res) {  // Semesters/Terms based on year
    try {
      const { batch, academicYear } = req.query;
      if (!batch || !academicYear) return res.status(400).json({ message: 'Batch and academicYear required' });

      const batchInfo = await BatchAcademicYears.findOne({ where: { batch } });
      if (!batchInfo) return res.status(404).json({ message: 'Batch not found' });

      const validYears = batchInfo.valid_academic_years;
      const yearIndex = validYears.indexOf(academicYear);
      if (yearIndex === -1) return res.status(400).json({ message: 'Invalid academic year for batch' });

      let periods = [];
      if (yearIndex === 0) {  // Year 1: Terms
        periods = ['Term-1', 'Term-2', 'Term-3', 'Term-4'];
      } else {  // Year 2+: Semesters (adjust naming: Sem 3, Sem 4 for year 2, etc.)
        const semNum = (yearIndex * 2) + 1;  // Year 2: Sem 3-4, etc.
        periods = [`Sem ${semNum}`, `Sem ${semNum + 1}`];
      }

      res.json(periods);
    } catch (error) {
      console.error('Error fetching valid periods:', error);
      res.status(500).json({ message: 'Error fetching valid periods', error: error.message });
    }
  },

  async isYearCompleted(academicYear) {
    const currentDate = new Date('2025-12-22');
    const currentMonth = currentDate.getMonth() + 1;
    const currentYear = currentDate.getFullYear();
    let currentAcadStartYear = currentYear;
    if (currentMonth < 8) {
      currentAcadStartYear = currentYear - 1;
    }
    const currentAcadYearStr = `${currentAcadStartYear}-${currentAcadStartYear + 1}`;
    return academicYear < currentAcadYearStr;
  },

  async getMyTermForPeriod(yearIndex, period) {
    let targetTerms;
    if (yearIndex === 0 && period.startsWith('Term-')) {
      const termNum = parseInt(period.split('-')[1]);
      targetTerms = [termNum];
    } else if (period.startsWith('Sem ')) {
      const semNum = parseInt(period.split(' ')[1]);
      const minTerm = (semNum - 1) * 2 + 1;
      targetTerms = [minTerm, minTerm + 1];
    } else {
      throw new Error('Invalid period');
    }
    return targetTerms;
  },

   async triggerSportsAudit(req, res) {
    console.log('[Sports Audit] Triggered.', req.body);
    try {
      const { batch, academicYear, period } = req.body;
      if (!batch || !academicYear) {
        return res.status(400).json({ message: 'Batch and academicYear required for audit' });
      }

      // Safe Truncate First
      await sequelize.query('TRUNCATE TABLE "app"."sports_shortfall" RESTART IDENTITY CASCADE;');
      console.log(`[Sports Audit] Truncated tables.`);

      const batchInfo = await BatchAcademicYears.findOne({ where: { batch } });
      if (!batchInfo) {
        console.error(`[Sports Audit] Batch ${batch} not found.`);
        return res.status(404).json({ message: 'Batch not found' });
      }

      // Determine Start/End Years
      const batchMatch = batch.match(/(20\d{2})/);
      if (!batchMatch) return res.status(400).json({ message: 'Invalid batch format' });
      const batchStartYear = parseInt(batchMatch[1], 10);
      
      const normalizedYear = academicYear.replace(/[–—]/g, '-');
      const selectedYearStart = parseInt(normalizedYear.split('-')[0], 10);

      let totalFlagged = 0;
      const results = [];

      // 3. Inclusive Loop: Audit from Start Year to Selected Year
      for (let y = batchStartYear; y <= selectedYearStart; y++) {
         const loopYearStr = `${y}-${y + 1}`;
         console.log(`[Sports Audit] Checking range: ${loopYearStr}...`);

         const isYear1Str = `${batchStartYear}-${batchStartYear + 1}`;
         
         if (loopYearStr === isYear1Str) {
            // Determine if Year 1 is COMPLETED
            const endOfYear1 = new Date(y + 1, 7, 31); // Aug 31
            const isCompleted = new Date() > endOfYear1;
            
            if (isCompleted) {
               console.log(`[Sports Audit] Year 1 (${loopYearStr}) Completed. Running Global Check...`);
               
               const allStudents = await DegreeProgressAudit.findAll({
                  where: {
                     class_year: batch,
                     enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] }
                  },
                  attributes: ['student_id', 'student_name'],
                  group: ['student_id', 'student_name'],
                  raw: true
               });

               const audits = await DegreeProgressAudit.findAll({
                  where: {
                     class_year: batch,
                     pe_group_name: { [Op.iLike]: '%Sports Courses%' },
                     enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] },
                  },
                  attributes: ['student_id', 'student_name', 'grade_result', 'my_term', 'course_code'],
                  raw: true,
               });

               const studentMap = {};
               allStudents.forEach(s => {
                  studentMap[s.student_id] = {
                     student_name: s.student_name,
                     passedTerms: new Set(),
                  };
               });

               for (const audit of audits) {
                  if (studentMap[audit.student_id]) {
                     const grade = audit.grade_result;
                     // Count if Pass OR In-Progress (null)
                     if (grade === 'Pass' || grade === null) {
                        studentMap[audit.student_id].passedTerms.add(audit.course_code);
                     }
                  }
               }

               let insertedCount = 0;
               for (const [studentId, data] of Object.entries(studentMap)) {
                  const numPassed = data.passedTerms.size;
                  if (numPassed < 4) {
                     const numFailed = 4 - numPassed;
                     const details = `Failed ${numFailed} Sports Courses in Year-1`;
                     await SportsShortfall.upsert({
                        student_id: studentId,
                        student_name: data.student_name,
                        batch,
                        academic_year: normalizedYear,
                        period: 'Year-1',
                        shortfall_details: details,
                        count_passed: numPassed,
                     });
                     insertedCount++;
                     results.push({ student_id: studentId, student_name: data.student_name, details });
                  }
               }
               totalFlagged += insertedCount;
            } else {
               // Year 1 In-Progress: Honor selected period/term
               if (y === selectedYearStart && period) {
                  console.log(`[Sports Audit] Year 1 (${loopYearStr}) In-Progress. Checking: ${period}...`);
                  
                  const yearIndex = batchInfo.valid_academic_years.indexOf(normalizedYear);
                  let targetTerms = [];
                  try {
                     targetTerms = (await sportsAuditingController.getMyTermForPeriod(yearIndex, period)).map(String);
                  } catch (e) { targetTerms = []; }

                  if (targetTerms.length > 0) {
                     const audits = await DegreeProgressAudit.findAll({
                        where: {
                           class_year: batch,
                           my_term: { [Op.in]: targetTerms },
                           pe_group_name: { [Op.iLike]: '%Sports Courses%' },
                           enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] },
                        },
                        attributes: ['student_id', 'student_name', 'grade_result', 'my_term'],
                        raw: true,
                     });

                     let termFlagged = 0;
                     for (const audit of audits) {
                        const grade = audit.grade_result;
                        if (grade !== null && grade !== 'Pass') {
                           await SportsShortfall.upsert({
                              student_id: audit.student_id,
                              student_name: audit.student_name,
                              batch,
                              academic_year: normalizedYear,
                              period: `Term-${audit.my_term}`,
                              shortfall_details: `Sports Course Failed in Term-${audit.my_term}`,
                              count_passed: 0,
                           });
                           termFlagged++;
                           results.push({ student_id: audit.student_id, student_name: audit.student_name, details: `Failed in Term-${audit.my_term}` });
                        }
                     }
                     totalFlagged += termFlagged;
                  }
               }
            }
         }
      }

      console.log(`[Sports Audit] Finished. Total Flagged: ${totalFlagged}`);
      res.json({ message: 'Sports audit completed', flaggedCount: totalFlagged, flaggedStudents: results });
    } catch (error) {
      console.error('[Sports Audit] CRITICAL ERROR:', error);
      res.status(500).json({ message: 'Error triggering audit', error: error.message });
    }
  },

  async getAuditData(req, res) {
    try {
      const { batch, academicYear, period, page = 1, limit = 100, search = '' } = req.query;
      
      const normalizedYear = academicYear ? academicYear.replace(/[–—]/g, '-') : null;

      const where = {};
      if (batch) where.batch = batch;
      if (normalizedYear) where.academic_year = normalizedYear;

      // Smart Period Logic:
      // Since Sports is a Year 1 requirement, we must be smart about which results we return.
      const batchMatch = batch ? batch.match(/(20\d{2})/) : null;
      if (batchMatch && normalizedYear) {
         const batchStartYear = parseInt(batchMatch[1], 10);
         const selectedYearStart = parseInt(normalizedYear.split('-')[0], 10);
         
         const isYear1 = selectedYearStart === batchStartYear;
         const isLaterYear = selectedYearStart > batchStartYear;

         if (isLaterYear) {
            // For any year after Year 1, we only show the global Year-1 results 
            // because there are no Sports courses in Year 2+.
            where.period = 'Year-1';
         } else if (isYear1) {
            // For Year 1, determine if it is completed
            const endOfYear1 = new Date(batchStartYear + 1, 7, 31); // Aug 31
            const isCompleted = new Date() > endOfYear1;
            
            if (isCompleted) {
               // If Year 1 is done, any selected term (1-4) should show the global Year-1 results
               where.period = 'Year-1';
            } else if (period) {
               // If Year 1 is in progress, only show the specific Term-X results
               where.period = period;
            }
         } else if (period) {
            where.period = period;
         }
      } else if (period) {
         where.period = period;
      }
      
      if (search) {
        where.student_name = { [Op.iLike]: `%${search}%` };
      }

      const totalCount = await SportsShortfall.count({ 
        where,
        distinct: true,
        col: 'student_id'
      });

      const offset = (parseInt(page) - 1) * parseInt(limit);
      
      const rows = await SportsShortfall.findAll({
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
      console.error('Error fetching Sports audit data:', error);
      res.status(500).json({ message: 'Error fetching audit data', error: error.message });
    }
  },
};

module.exports = sportsAuditingController;