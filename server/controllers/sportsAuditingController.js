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
         // Logic Update: Ignore 'period' filter for logic. 
         // We rely on "Year 1 Completion" status based on Date.

         const { batch, academicYear } = req.body; // Period is ignored for logic
         if (!batch || !academicYear) {
            return res.status(400).json({ message: 'Batch and academicYear required for audit' });
         }

         // Safe Truncate First
         await sequelize.query('TRUNCATE TABLE "app"."sports_shortfall" RESTART IDENTITY CASCADE;');
         console.log(`[Sports Audit] Truncated tables.`);

         const batchInfo = await BatchAcademicYears.findOne({ where: { batch } });
         if (!batchInfo) {
            return res.status(404).json({ message: 'Batch not found' });
         }

         // Determine Year 1 Status
         const batchMatch = batch.match(/(20\d{2})/);
         if (!batchMatch) return res.status(400).json({ message: 'Invalid batch format' });
         const batchStartYear = parseInt(batchMatch[1], 10);

         const normalizedYear = academicYear.replace(/[–—]/g, '-');

         // Calculate Year 1 End Date (Aug 31 of StartYear + 1)
         const endOfYear1 = new Date(batchStartYear + 1, 7, 31); // Month is 0-indexed (7=Aug)
         const isYear1Completed = new Date() > endOfYear1;

         console.log(`[Sports Audit] Batch Start: ${batchStartYear}, Year 1 End: ${endOfYear1.toDateString()}, Completed? ${isYear1Completed}`);

         // Fetch ALL Sports Records for the batch (No period filter)
         const audits = await DegreeProgressAudit.findAll({
            where: {
               class_year: batch,
               pe_group_name: { [Op.iLike]: '%Sports Courses%' },
               enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] },
            },
            attributes: ['student_id', 'student_name', 'grade_result', 'course_code', 'my_term'],
            raw: true,
         });

         // Get list of all students to ensure we catch those with 0 records (if Global check)
         const allStudents = await DegreeProgressAudit.findAll({
            where: {
               class_year: batch,
               enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] }
            },
            attributes: ['student_id', 'student_name'],
            group: ['student_id', 'student_name'],
            raw: true
         });

         // Group Data
         const studentMap = {};
         allStudents.forEach(s => {
            studentMap[s.student_id] = {
               student_name: s.student_name,
               passedCourses: new Set(),
               failedCourses: []
            };
         });

         for (const record of audits) {
            if (studentMap[record.student_id]) {
               const grade = record.grade_result;
               // "Pass" or "Enrolled" (null) counts as satisfying for now (Potential)
               if (grade === 'Pass' || grade === null) {
                  studentMap[record.student_id].passedCourses.add(record.course_code);
               } else {
                  // Failed (e.g. 'Fail', 'F', etc.)
                  studentMap[record.student_id].failedCourses.push({
                     course: record.course_code,
                     term: record.my_term
                  });
               }
            }
         }

         let flaggedCount = 0;
         const results = [];

         // Evaluation
         for (const [studentId, data] of Object.entries(studentMap)) {
            let isShortfall = false;
            let details = '';
            let countPassed = data.passedCourses.size;

            if (isYear1Completed) {
               // Global Check: Must have 4 Passes (or potential passes)
               if (countPassed < 4) {
                  isShortfall = true;
                  details = `Shortfall: ${countPassed}/4 Sports Completed`;
               }
            } else {
               // In-Progress Check: Only flag if failures exist AND requirement not met.
               // If they have 4 passes (or potential), they are safe regardless of extra failures.
               if (data.failedCourses.length > 0 && countPassed < 4) {
                  isShortfall = true;
                  const failedList = data.failedCourses.map(f => `${f.course}(T${f.term})`).join(', ');
                  details = `Failed Sports: ${failedList}`;
                  // We do NOT reset countPassed to 0 here, so we can potentially see they have some progress
               }
            }

            if (isShortfall) {
               await SportsShortfall.upsert({
                  student_id: studentId,
                  student_name: data.student_name,
                  batch,
                  academic_year: normalizedYear,
                  period: isYear1Completed ? 'Year-1' : 'In-Progress', // Use generic label
                  shortfall_details: details,
                  count_passed: countPassed,
               });
               flaggedCount++;
               results.push({ student_id: studentId, student_name: data.student_name, details });
            }
         }

         console.log(`[Sports Audit] Finished. Total Flagged: ${flaggedCount}`);
         res.json({ message: 'Sports audit completed', flaggedCount: flaggedCount, flaggedStudents: results });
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