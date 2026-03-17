// server/controllers/pgSportsAuditingController.js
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
         console.log(`[PG Sports Audit] Fetched ${uniqueBatches.length} unique batches.`);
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
         console.log(`[PG Sports Audit] Fetching valid academic years for batch: ${batch}`);
         const batchInfo = await PgAcademicYears.findOne({ where: { batch } });
         if (!batchInfo) return res.status(404).json({ message: 'Batch not found' });
         console.log(`[PG Sports Audit] Found ${batchInfo.valid_academic_years?.length || 0} years for ${batch}`);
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
         console.log(`[PG Sports Audit] Returning ${periods.length} periods for ${batch}`);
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
      const DEBUG_STUDENTS = new Set(['240049', '240038']); // ← remove after investigation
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
         console.log(`[PG Sports Audit] Starting audit for batch: "${batch}"`);

         await sequelize.query('TRUNCATE TABLE "app"."pg_sports_shortfall" RESTART IDENTITY CASCADE;');
         console.log(`[PG Sports Audit] Truncated previous shortfall records.`);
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

         // UNIFIED SPORTS AUDIT LOGIC
         const requiredPasses = (batch.startsWith('MSC') || batch.startsWith('PGPEI')) ? 2 : 4;
         console.log(`[PG Sports Audit] Required passes for ${batch}: ${requiredPasses}`);
         
         // 1. Fetch all Sports records for the batch
         // Use flexible OR match to catch both "Sports" and "Sports Courses" variants
         const audits = await PgDegreeProgressAudit.findAll({
            where: {
               class_year: batch,
               [Op.or]: [
                  { pe_group_name: { [Op.iLike]: '%Sports Courses%' } },
                  { pe_group_name: { [Op.iLike]: '%Sports%' } },
               ],
               enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] },
            },
            attributes: ['student_id', 'student_name', 'grade_result', 'grade', 'course_code', 'my_term'],
            raw: true,
         });

         // 2. Fetch all unique students in the batch to ensure everyone is checked
         const allStudents = await PgDegreeProgressAudit.findAll({
            where: {
               class_year: batch,
               enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] }
            },
            attributes: ['student_id', 'student_name'],
            group: ['student_id', 'student_name'],
            raw: true
         });

         console.log(`[PG Sports Audit] Found ${allStudents.length} total students, ${audits.length} sports records.`);

         // DEBUG: check if target students are in allStudents (active, non-withdrawn)
         DEBUG_STUDENTS.forEach(id => {
            const found = allStudents.find(s => String(s.student_id) === id);
            if (!found) {
               console.log(`[DEBUG ${id}] ❌ NOT in allStudents — likely Withdrawn/Inactive in PgDegreeProgressAudit for batch=${batch}.`);
            } else {
               console.log(`[DEBUG ${id}] ✅ Found in allStudents: name=${found.student_name}`);
            }
            const sportsRecs = audits.filter(r => String(r.student_id) === id);
            if (sportsRecs.length === 0) {
               console.log(`[DEBUG ${id}] ❌ No sports records found (pe_group_name ILIKE '%Sports%' returned nothing for this student). Check pe_group_name values in DB.`);
            } else {
               console.log(`[DEBUG ${id}] ✅ Found ${sportsRecs.length} sports record(s):`);
               sportsRecs.forEach(r => console.log(`  course=${r.course_code}  my_term=${r.my_term}  grade_result=${r.grade_result}  grade=${r.grade}`));
            }
         });

         const studentMap = {};
         allStudents.forEach(s => {
            studentMap[s.student_id] = { student_name: s.student_name, passedCount: 0 };
         });

         // 3. Count passes
         for (const record of audits) {
            if (studentMap[record.student_id]) {
               const grade = record.grade_result;
               const isPass = grade && grade.trim().toLowerCase() === 'pass';
               if (DEBUG_STUDENTS.has(String(record.student_id))) {
                  console.log(`[DEBUG ${record.student_id}]   Evaluating course=${record.course_code}  grade_result="${grade}"  isPass=${isPass}`);
               }
               if (isPass) {
                  studentMap[record.student_id].passedCount++;
               }
            } else if (DEBUG_STUDENTS.has(String(record.student_id))) {
               console.log(`[DEBUG ${record.student_id}] ⚠️  Sports record found but student_id not in studentMap — student may be Withdrawn/Inactive.`);
            }
         }

         const summaryEntries = Object.entries(studentMap);
         for (let i = 0; i < summaryEntries.length; i++) {
            const [studentId, data] = summaryEntries[i];
            if (i % 50 === 0 || i === summaryEntries.length - 1) {
               auditManager.updateProgress('PG_SPORTS', batch, 10 + (i / summaryEntries.length) * 90);
            }
            
            const passedCount = data.passedCount;
            if (DEBUG_STUDENTS.has(String(studentId))) {
               console.log(`[DEBUG ${studentId}] → Final passedCount=${passedCount}  requiredPasses=${requiredPasses}  willFlag=${passedCount < requiredPasses}`);
            }
            if (passedCount < requiredPasses) {
               const shortfallDetail = `Shortfall: ${passedCount}/${requiredPasses} Sports Completed`;
               await PgSportsShortfall.upsert({
                  student_id: studentId,
                  student_name: data.student_name,
                  batch,
                  academic_year: normalizedYear,
                  period: req.body.period || 'In-Progress',
                  shortfall_details: shortfallDetail,
                  count_passed: passedCount,
               });
               flaggedCount++;
               results.push({ student_id: studentId, student_name: data.student_name, details: shortfallDetail });
            }
         }

         auditManager.updateProgress('PG_SPORTS', batch, 100);
         console.log(`[PG Sports Audit] Completed. Flagged ${flaggedCount} students out of ${summaryEntries.length}.`);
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
