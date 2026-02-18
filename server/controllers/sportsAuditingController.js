// server/controllers/sportsAuditingController.js
// Controller for Sports auditing: determine global vs per-term based on year completion

const { Op, fn, col } = require('sequelize');
const sequelize = require('../config/connection');
const DegreeProgressAudit = require('../models/DegreeProgressAudit');
const BatchAcademicYears = require('../models/BatchAcademicYears');
const SportsShortfall = require('../models/SportsShortfall');
const { getAuditManager } = require('../utils/AuditManager');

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
      // console.log('[Sports Audit] Triggered.', req.body);
      const { batch, academicYear } = req.body;
      if (!batch || !academicYear) {
         return res.status(400).json({ message: 'Batch and academicYear required for audit' });
      }

      const auditManager = getAuditManager();
      let isLocked = false;

      try {

      if (!auditManager.acquireLock('SPORTS', batch)) {
        return res.status(409).json({ message: 'An audit for this batch is already in progress.' });
      }
      isLocked = true;

      // Safe Truncate First
      await sequelize.query('TRUNCATE TABLE "app"."sports_shortfall" RESTART IDENTITY CASCADE;');
      auditManager.updateProgress('SPORTS', batch, 5);
      // console.log(`[Sports Audit] Truncated tables.`);

         const batchInfo = await BatchAcademicYears.findOne({ where: { batch } });
         if (!batchInfo) {
            return res.status(404).json({ message: 'Batch not found' });
         }

         // Determine Year 1 Status
         const batchMatch = batch.match(/(20\d{2})/);
         if (!batchMatch) return res.status(400).json({ message: 'Invalid batch format' });
         const batchStartYear = parseInt(batchMatch[1], 10);

         const normalizedYear = academicYear.replace(/[–—]/g, '-');

         const cleanStr = (val) => {
            if (!val) return '';
            return val.toString().replace(/#/g, '').trim();
         };

         // Determine Selected Year Start
         const selectedYearStart = parseInt(normalizedYear.split('-')[0], 10);
         
         // Calculate Year 1 End Date (Aug 31 of StartYear + 1)
         const endOfYear1 = new Date(batchStartYear + 1, 7, 31); // Month is 0-indexed (7=Aug)
         const isYear1Completed = new Date() > endOfYear1;

         // console.log(`[Sports Audit] Batch: ${batch}, Year 1 Context: ${batchStartYear === selectedYearStart}, Completed: ${isYear1Completed}`);

         let flaggedCount = 0;
         const results = [];

         if (batchStartYear === selectedYearStart) {
            // --- YEAR 1 CONTEXT: FAIL-ONLY SCAN ---
            console.log(`[Sports Audit] Running Year 1 Fail-Only Scan for Period: ${req.body.period || 'Implicit'}`);

            // Fetch ALL Sports Records for this batch (No SQL filter on my_term to avoid crash)
            const audits = await DegreeProgressAudit.findAll({
               where: {
                  class_year: batch,
                  pe_group_name: { [Op.iLike]: '%Sports Courses%' },
                  enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] },
               },
               attributes: ['student_id', 'student_name', 'grade_result', 'grade', 'course_code', 'my_term'],
               raw: true,
            });

            // Map Term to maxMyTerm
            let maxMyTerm = 1;
            const periodStr = req.body.period || '';
            if (periodStr.includes('Term-3') || periodStr.includes('Term-4') || periodStr.includes('Sem 2')) {
               maxMyTerm = 2;
            }

            // Group by Student -> Course -> Grades
            const studentMap = {};
            for (const record of audits) {
               if (!studentMap[record.student_id]) {
                  studentMap[record.student_id] = { name: record.student_name, courses: {}, maxTermInRecords: 0 };
               }
               const student = studentMap[record.student_id];
               const termVal = parseInt(record.my_term) || 0;
               if (termVal > student.maxTermInRecords) student.maxTermInRecords = termVal;

               const code = cleanStr(record.course_code);
               if (!student.courses[code]) {
                  student.courses[code] = { allGrades: new Set(), gradesInRange: new Set(), letterGrade: '' };
               }
               
               student.courses[code].allGrades.add(record.grade_result);
               if (termVal <= maxMyTerm) {
                  student.courses[code].gradesInRange.add(record.grade_result);
               }
               if (record.grade_result === 'Fail') {
                  student.courses[code].letterGrade = record.grade || 'F';
               }
            }

            const studentEntries = Object.entries(studentMap);
            for (let i = 0; i < studentEntries.length; i++) {
               const [studentId, data] = studentEntries[i];
               if (i % 50 === 0) auditManager.updateProgress('SPORTS', batch, 10 + (i / studentEntries.length) * 85);

               const failedCourses = [];
               
               // Repeater check: if student has terms > 2, treat them as special case and look at ALL terms
               const isRepeater = data.maxTermInRecords > 2;

               for (const [code, info] of Object.entries(data.courses)) {
                  // Determine scope
                  const gradesToConsider = isRepeater ? info.allGrades : info.gradesInRange;
                  
                  // A course is only a failure flag if it has 'Fail' AND NOT ('Pass' or Enrolled/null)
                  // We look across ALL terms to see if they've cleared/enrolled in it later
                  const hasPass = info.allGrades.has('Pass') || info.allGrades.has(null);
                  const hasFailInRange = gradesToConsider.has('Fail');

                  // If they have a fail in scope and haven't passed/enrolled in it anywhere
                  if (hasFailInRange && !hasPass) {
                     failedCourses.push(`${code} (${info.letterGrade || 'F'})`);
                  }
               }

               if (failedCourses.length > 0) {
                  const details = `Failed: ${failedCourses.join(', ')}`;
                  await SportsShortfall.upsert({
                     student_id: studentId,
                     student_name: data.name,
                     batch,
                     academic_year: normalizedYear,
                     period: req.body.period || 'In-Progress',
                     shortfall_details: details,
                     count_passed: 0,
                  });
                  flaggedCount++;
                  results.push({ student_id: studentId, student_name: data.name, details });
               }
            }
            // console.log(`[Sports Audit] Year 1 Scan Done. Flagged: ${flaggedCount}`);

         } else {
            // --- STANDARD CONTEXT: 4-PASS REQUIREMENT (GLOBAL) ---
            // console.log(`[Sports Audit] Running Standard Completion Check (Target: 4 Passes)...`);

            // Fetch ALL Sports Records for the batch (Cumulative)
            const audits = await DegreeProgressAudit.findAll({
               where: {
                  class_year: batch,
                  pe_group_name: { [Op.iLike]: '%Sports Courses%' },
                  enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] },
               },
               attributes: ['student_id', 'student_name', 'grade_result', 'grade', 'course_code'],
               raw: true,
            });

            // Need all students to catch 0-record cases
            const allStudents = await DegreeProgressAudit.findAll({
               where: {
                  class_year: batch,
                  enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] }
               },
               attributes: ['student_id', 'student_name'],
               group: ['student_id', 'student_name'],
               raw: true
            });

            const studentMap = {};
            allStudents.forEach(s => {
               studentMap[s.student_id] = { student_name: s.student_name, passedCount: 0 };
            });

            for (const record of audits) {
               if (studentMap[record.student_id]) {
                  const grade = record.grade_result;
                  const isPass = grade && grade.trim().toLowerCase() === 'pass';
                  const isInProgress = (grade === null || grade === undefined) && !isYear1Completed;

                  if (isPass || isInProgress) {
                     studentMap[record.student_id].passedCount++;
                  }
               }
            }

            const summaryEntries = Object.entries(studentMap);
            for (let i = 0; i < summaryEntries.length; i++) {
               const [studentId, data] = summaryEntries[i];
               if (i % 50 === 0) auditManager.updateProgress('SPORTS', batch, 10 + (i / summaryEntries.length) * 85);

               const passedCount = data.passedCount;
               if (passedCount < 4) {
                  const shortfallDetail = `Shortfall: ${passedCount}/4 Sports Completed`;

                  await SportsShortfall.upsert({
                     student_id: studentId,
                     student_name: data.student_name,
                     batch,
                     academic_year: normalizedYear,
                     period: isYear1Completed ? 'Year-1' : (req.body.period || 'In-Progress'),
                     shortfall_details: shortfallDetail,
                     count_passed: passedCount,
                  });
                  flaggedCount++;
                  results.push({ student_id: studentId, student_name: data.student_name, details: shortfallDetail });
               }
            }
         }

         console.log(`[Sports Audit] Finished. Total Flagged: ${flaggedCount}`);
         auditManager.updateProgress('SPORTS', batch, 100);
         res.json({ message: 'Sports audit completed', flaggedCount: flaggedCount, flaggedStudents: results });
      } catch (error) {
         console.error('[Sports Audit] CRITICAL ERROR:', error);
         res.status(500).json({ message: 'Error triggering audit', error: error.message });
      } finally {
         if (isLocked) {
           auditManager.releaseLock('SPORTS', batch);
         }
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
         console.error('Error fetching Sports audit data:', error);
         res.status(500).json({ message: 'Error fetching audit data', error: error.message });
      }
   },
};

module.exports = sportsAuditingController;