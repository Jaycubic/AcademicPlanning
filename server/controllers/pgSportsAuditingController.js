// server/controllers/pgSportsAuditingController.js
// PG Controller for Sports auditing: determine global vs per-term based on year completion

const { Op, fn, col } = require('sequelize');
const sequelize = require('../config/connection');
const PgDegreeProgressAudit = require('../models/PgDegreeProgressAudit');
const PgAcademicYears = require('../models/PgAcademicYears');
const PgSportsShortfall = require('../models/PgSportsShortfall');
const { getAuditManager } = require('../utils/AuditManager');

const pgSportsAuditingController = {
   async getUniqueBatches(req, res) {
      try {
         const search = req.query.search || '';
         const where = { class_year: { [Op.not]: null } };
         if (search) where.class_year[Op.iLike] = `%${search}%`;
         const values = await PgDegreeProgressAudit.findAll({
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
         const batchInfo = await PgAcademicYears.findOne({ where: { batch } });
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
         const batchInfo = await PgAcademicYears.findOne({ where: { batch } });
         if (!batchInfo) return res.status(404).json({ message: 'Batch not found' });
         const validYears = batchInfo.valid_academic_years;
         const yearIndex = validYears.indexOf(academicYear);
         if (yearIndex === -1) return res.status(400).json({ message: 'Invalid academic year for batch' });
         let periods = [];
         const isMsc = batch.startsWith('MSC');

         if (isMsc) {
            // Masters: Sem 1-4 (2 per year)
            const semStart = (yearIndex * 2) + 1;
            periods = [`Sem ${semStart}`, `Sem ${semStart + 1}`];
         } else {
            // Postgraduate: Term 1-8 (4 per year)
            const termStart = (yearIndex * 4) + 1;
            periods = [`Term-${termStart}`, `Term-${termStart + 1}`, `Term-${termStart + 2}`, `Term-${termStart + 3}`];
         }
         res.json(periods);
      } catch (error) {
         console.error('Error fetching valid periods:', error);
         res.status(500).json({ message: 'Error fetching valid periods', error: error.message });
      }
   },

   async isYearCompleted(academicYear) {
      const currentDate = new Date();
      const currentMonth = currentDate.getMonth() + 1;
      const currentYear = currentDate.getFullYear();
      let currentAcadStartYear = currentYear;
      if (currentMonth < 8) {
         currentAcadStartYear = currentYear - 1;
      }
      const currentAcadYearStr = `${currentAcadStartYear}-${currentAcadStartYear + 1}`;
      return academicYear < currentAcadYearStr;
   },

   async triggerSportsAudit(req, res) {
      const { batch, academicYear } = req.body;
      if (!batch || !academicYear) {
         return res.status(400).json({ message: 'Batch and academicYear required for audit' });
      }

      const auditManager = getAuditManager();
      let isLocked = false;

      try {
         if (!auditManager.acquireLock('PG_SPORTS', batch)) {
            return res.status(409).json({ message: 'An audit for this batch is already in progress.' });
         }
         isLocked = true;

         await sequelize.query('TRUNCATE TABLE "app"."pg_sports_shortfall" RESTART IDENTITY CASCADE;');
         auditManager.updateProgress('PG_SPORTS', batch, 5);

         const batchInfo = await PgAcademicYears.findOne({ where: { batch } });
         if (!batchInfo) {
            return res.status(404).json({ message: 'Batch not found' });
         }

         const batchMatch = batch.match(/(20\d{2})/);
         if (!batchMatch) return res.status(400).json({ message: 'Invalid batch format' });
         const batchStartYear = parseInt(batchMatch[1], 10);
         const normalizedYear = academicYear.replace(/[–—]/g, '-');
         const cleanStr = (val) => val ? val.toString().replace(/#/g, '').trim() : '';
         const selectedYearStart = parseInt(normalizedYear.split('-')[0], 10);
         const endOfYear1 = new Date(batchStartYear + 1, 7, 31);
         const isYear1Completed = new Date() > endOfYear1;

         let flaggedCount = 0;
         const results = [];

         if (batchStartYear === selectedYearStart) {
            // YEAR 1 FAIL-ONLY SCAN
            const audits = await PgDegreeProgressAudit.findAll({
               where: {
                  class_year: batch,
                  pe_group_name: { [Op.iLike]: '%Sports Courses%' },
                  enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] },
               },
               attributes: ['student_id', 'student_name', 'grade_result', 'grade', 'course_code', 'my_term'],
               raw: true,
            });

            let maxMyTermScope = 1;
            const periodStr = req.body.period || '';
            if (periodStr.includes('Term-3') || periodStr.includes('Term-4') || periodStr.includes('Sem 2')) {
               maxMyTermScope = 2;
            }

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
               if (termVal <= maxMyTermScope) {
                  student.courses[code].gradesInRange.add(record.grade_result);
               }
               if (record.grade_result === 'Fail') {
                  student.courses[code].letterGrade = record.grade || 'F';
               }
            }

            const studentEntries = Object.entries(studentMap);
            for (let i = 0; i < studentEntries.length; i++) {
               const [studentId, data] = studentEntries[i];
               if (i % 50 === 0) auditManager.updateProgress('PG_SPORTS', batch, 10 + (i / studentEntries.length) * 85);

               const failedCourses = [];
               const isRepeater = data.maxTermInRecords > 2;
               for (const [code, info] of Object.entries(data.courses)) {
                  const gradesToConsider = isRepeater ? info.allGrades : info.gradesInRange;
                  const hasPass = info.allGrades.has('Pass') || info.allGrades.has(null);
                  const hasFailInRange = gradesToConsider.has('Fail');
                  if (hasFailInRange && !hasPass) {
                     failedCourses.push(`${code} (${info.letterGrade || 'F'})`);
                  }
               }

               if (failedCourses.length > 0) {
                  const details = `Failed: ${failedCourses.join(', ')}`;
                  await PgSportsShortfall.upsert({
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
         } else {
            // STANDARD 4-PASS REQUIREMENT (GLOBAL)
            const audits = await PgDegreeProgressAudit.findAll({
               where: {
                  class_year: batch,
                  pe_group_name: { [Op.iLike]: '%Sports Courses%' },
                  enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] },
               },
               attributes: ['student_id', 'student_name', 'grade_result', 'grade', 'course_code'],
               raw: true,
            });

            const allStudents = await PgDegreeProgressAudit.findAll({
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
            const requiredPasses = (batch.startsWith('MSC') || batch.startsWith('PGPEI')) ? 2 : 4;

            for (let i = 0; i < summaryEntries.length; i++) {
               const [studentId, data] = summaryEntries[i];
               if (i % 50 === 0) auditManager.updateProgress('PG_SPORTS', batch, 10 + (i / summaryEntries.length) * 85);
               const passedCount = data.passedCount;
               if (passedCount < requiredPasses) {
                  const shortfallDetail = `Shortfall: ${passedCount}/${requiredPasses} Sports Completed`;
                  await PgSportsShortfall.upsert({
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

         auditManager.updateProgress('PG_SPORTS', batch, 100);
         res.json({ message: 'PG Sports audit completed', flaggedCount, flaggedStudents: results });
      } catch (error) {
         console.error('[PG Sports Audit] CRITICAL ERROR:', error);
         res.status(500).json({ message: 'Error triggering audit', error: error.message });
      } finally {
         if (isLocked) {
            auditManager.releaseLock('PG_SPORTS', batch);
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

      if (batch && normalizedYear) {
         // ... existing logic to set where.period ...
         const batchMatch = batch.match(/(20\d{2})/);
         if (batchMatch) {
            const batchStartYear = parseInt(batchMatch[1], 10);
            const selectedYearStart = parseInt(normalizedYear.split('-')[0], 10);
            const isYear1 = selectedYearStart === batchStartYear;
            const isLaterYear = selectedYearStart > batchStartYear;
            if (isLaterYear) {
               where.period = 'Year-1';
            } else if (isYear1) {
               const endOfYear1 = new Date(batchStartYear + 1, 7, 31);
               const isCompleted = new Date() > endOfYear1;
               if (isCompleted) {
                  where.period = 'Year-1';
               } else if (period) {
                  where.period = period;
               }
            } else if (period) {
               where.period = period;
            }
         } else if (period) {
            where.period = period;
         }
      } else if (period) {
         where.period = period;
      }

      if (search) {
         where[Op.or] = [
            { student_name: { [Op.iLike]: `%${search}%` } },
            { student_id: { [Op.iLike]: `%${search}%` } }
         ];
      }
      const totalCount = await PgSportsShortfall.count({
         where,
         distinct: true,
         col: 'student_id'
      });
      const offset = (parseInt(page) - 1) * parseInt(limit);
      const rows = await PgSportsShortfall.findAll({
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
         console.error('Error fetching PG Sports audit data:', error);
         res.status(500).json({ message: 'Error fetching audit data', error: error.message });
      }
   },
};

module.exports = pgSportsAuditingController;
