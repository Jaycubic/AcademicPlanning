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
      // Using TRUNCATE TABLE ... RESTART IDENTITY CASCADE for fresh IDs and efficiency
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

      // Inclusive Loop: Audit from Start Year to Selected Year
      for (let y = batchStartYear; y <= selectedYearStart; y++) {
        const loopYearStr = `${y}-${y + 1}`;
        console.log(`[Sports Audit] Checking range: ${loopYearStr}...`);

        // Check if this year is Year 1
        const isYear1Str = `${batchStartYear}-${batchStartYear + 1}`;
        
        if (loopYearStr === isYear1Str) {
           // Check if Year 1 is completed
           const endOfYear1 = new Date(y + 1, 7, 31);
           const currentDate = new Date();
           const isCompleted = currentDate > endOfYear1;
           
           if (isCompleted) {
             console.log(`[Sports Audit] Year 1 (${loopYearStr}) Completed. Running Global Sports Check...`);
             // Global Check logic
             const audits = await DegreeProgressAudit.findAll({
              where: {
                class_year: batch,
                my_term: { [Op.in]: ['1', '2', '3', '4'] },
                enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] },
              },
              attributes: ['student_id', 'student_name', 'pe_group_name', 'grade_result', 'my_term'],
              raw: true,
            });

            const studentMap = {};
            for (const audit of audits) {
              if (!studentMap[audit.student_id]) {
                studentMap[audit.student_id] = {
                  student_name: audit.student_name,
                  passedTerms: new Set(),
                };
              }
              if (audit.pe_group_name && audit.pe_group_name.includes('Sports Courses') && audit.grade_result === 'Pass') {
                studentMap[audit.student_id].passedTerms.add(audit.my_term);
              }
            }

            let insertedCount = 0;
            const globalPeriod = 'Year-1';
            for (const [studentId, data] of Object.entries(studentMap)) {
               const numPassed = data.passedTerms.size;
               if (numPassed < 4) {
                 const details = `Only ${numPassed} sports passes completed in Year-1`;
                 await SportsShortfall.upsert({
                    student_id: studentId,
                    student_name: data.student_name,
                    batch,
                    academic_year: normalizedYear, // Persist for selected view
                    period: globalPeriod,
                    shortfall_details: details,
                    count_passed: numPassed,
                 });
                 // Socket emit skipped inside loop for perf, or batched? Original had it per student. 
                 // Keeping it minimal or moving outside.
                 insertedCount++;
                 results.push({ student_id: studentId, student_name: data.student_name, count_passed: numPassed, details });
               }
            }
            totalFlagged += insertedCount;
            console.log(`[Sports Audit] Year 1 Global Check Done. Flagged: ${insertedCount}`);

           } else {
             // Year 1 In-Progress (Per Term Check if selected)
             // Only run if this is the SELECTED year and we have a PERIOD
             if (y === selectedYearStart && period) {
               console.log(`[Sports Audit] Year 1 (${loopYearStr}) In-Progress. Checking Period: ${period}...`);
               
               // Logic for specific period
               // Determine valid terms for this period
               const validYears = batchInfo.valid_academic_years;
               const yearIndex = validYears.indexOf(normalizedYear);
               let targetTerms = [];
               try {
                 targetTerms = (await sportsAuditingController.getMyTermForPeriod(yearIndex, period)).map(String);
               } catch (e) { console.warn('Invalid period for term check', e); targetTerms = []; }

               if (targetTerms.length > 0) {
                 const audits = await DegreeProgressAudit.findAll({
                    where: {
                      class_year: batch,
                      my_term: { [Op.in]: targetTerms },
                      enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] },
                    },
                    attributes: ['student_id', 'student_name', 'pe_group_name', 'grade_result', 'my_term'],
                    raw: true,
                 });

                 const studentMap = {};
                 for (const audit of audits) {
                    const key = `${audit.student_id}-${audit.my_term}`;
                    if (!studentMap[key]) {
                      studentMap[key] = {
                        student_name: audit.student_name,
                         hasSports: false,
                         gradeResult: null,
                      };
                    }
                    if (audit.pe_group_name && audit.pe_group_name.includes('Sports Courses')) {
                      studentMap[key].hasSports = true;
                      studentMap[key].gradeResult = audit.grade_result;
                    }
                 }

                 let termFlagged = 0;
                 for (const [key, data] of Object.entries(studentMap)) {
                    const [studentId, myTerm] = key.split('-');
                    const termName = `Term-${myTerm}`;
                    if (data.hasSports && data.gradeResult !== null && data.gradeResult !== 'Pass') {
                       const details = `Failed Sports Course in ${termName}`;
                       await SportsShortfall.upsert({
                          student_id: studentId,
                          student_name: data.student_name,
                          batch,
                          academic_year: normalizedYear,
                          period: termName,
                          shortfall_details: details,
                          count_passed: 0,
                       });
                       termFlagged++;
                       results.push({ student_id: studentId, student_name: data.student_name, term: termName, details });
                    }
                 }
                 totalFlagged += termFlagged;
                 console.log(`[Sports Audit] Year 1 Term Check Done. Flagged: ${termFlagged}`);
               }
             }
           }
        } else {
             console.log(`[Sports Audit] Skipping ${loopYearStr} (Sports is Year 1 only).`);
        }
      }

      console.log(`[Sports Audit] Finished. Total Flagged: ${totalFlagged}`);
      if (totalFlagged === 0) console.log(`[Sports Audit] Result: 0 shortfalls found.`);

      res.json({ message: 'Sports audit completed', flaggedCount: totalFlagged, flaggedStudents: results });
    } catch (error) {
      console.error('[Sports Audit] CRITICAL ERROR:', error);
      res.status(500).json({ message: 'Error triggering audit', error: error.message });
    }
  },

  async getAuditData(req, res) {
    try {
      const { batch, academicYear, period, page = 1, limit = 100, search = '' } = req.query;
      
      // Filter logic: Batch/Year required. Period optional (Global vs Term view)
      // Actually console sends all filters.
      const where = {};
      if (batch) where.batch = batch;
      if (academicYear) where.academic_year = academicYear;
      if (period) where.period = period;
      
      if (search) {
        where.student_name = { [Op.iLike]: `%${search}%` };
      }

      // Calculate total for stats
      const totalCount = await SportsShortfall.count({ 
        where,
        distinct: true,
        col: 'student_id'
      });

      // Pagination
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