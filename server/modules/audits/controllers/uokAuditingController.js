// server/controllers/uokAuditingController.js
// Controller for UoK auditing: uniques, filter intelligence, trigger audit

const { Op, fn, col } = require('sequelize');
const sequelize = require('../../../config/connection');
const DegreeProgressAudit = require('../../../models/DegreeProgressAudit');
const BatchAcademicYears = require('../../../models/BatchAcademicYears');
const { performUokAuditing } = require('../../../service/uokAuditingCron');
const UokFinePerformingArts = require('../../../models/UokFinePerformingArts');
const UokHumanities = require('../../../models/UokHumanities');
const UokPhysicalNaturalSciences = require('../../../models/UokPhysicalNaturalSciences');
const UokGlobalStudies = require('../../../models/UokGlobalStudies');
const UokSocialSciences = require('../../../models/UokSocialSciences');
const { getAuditManager } = require('../../../utils/AuditManager');
const auditEngine = require('../../../service/audit/auditEngine');
const { buildCohortFilter } = require('../../../utils/cohortFilter');

const UOKS = [
  { name: 'UoK - Fine & Performing Arts', model: UokFinePerformingArts },
  { name: 'UoK - Humanities', model: UokHumanities },
  { name: 'UoK - Physical & Natural Sciences', model: UokPhysicalNaturalSciences },
  { name: 'UoK - Global Studies', model: UokGlobalStudies },
  { name: 'UoK - Social Sciences', model: UokSocialSciences },
];

const uokAuditingController = {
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
      if (yearIndex === 0) {  // Year 1: Terms
        periods = ['Term-1', 'Term-2', 'Term-3', 'Term-4'];
      } else {  // Year 2+: Semesters
        const semNum = (yearIndex * 2) + 1;
        periods = [`Sem ${semNum}`, `Sem ${semNum + 1}`];
      }

      res.json(periods);
    } catch (error) {
      console.error('Error fetching valid periods:', error);
      res.status(500).json({ message: 'Error fetching valid periods', error: error.message });
    }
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

  async triggerUokAudit(req, res) {
    // console.log('[UoK Audit] Triggered.', req.body);
    const { batch, academicYear, fourthYearIds, cohortMode, auditMode } = req.body;
    if (!batch || !academicYear) return res.status(400).json({ message: 'Batch and Academic Year required' });
    const cohortFilter = buildCohortFilter(fourthYearIds, cohortMode || 'include');
    const isSpecific = auditMode === 'specific';

    const auditManager = getAuditManager();
    let isLocked = false;

    try {
      if (!(await auditManager.acquireLock('UOK', batch))) {
        return res.status(409).json({ message: 'An audit for this batch is already in progress.' });
      }
      isLocked = true;

      // Normalize academic year
      const normalizedYear = academicYear.replace(/[–—]/g, '-');

      // Safe Truncate First (Clean start)
      for (let i = 0; i < UOKS.length; i++) {
        const uok = UOKS[i];
        await sequelize.query(`TRUNCATE TABLE "app"."${uok.model.tableName}" RESTART IDENTITY CASCADE;`);
        auditManager.updateProgress('UOK', batch, (i / (UOKS.length + 1)) * 10); // Initial 10% for truncation
      }
      // console.log(`[UoK Audit] Truncated tables for fresh run.`);

      // 1. Determine Batch Start Year
      const batchMatch = batch.match(/(20\d{2})/);
      if (!batchMatch) return res.status(400).json({ message: 'Invalid batch format' });
      const batchStartYear = parseInt(batchMatch[1], 10);
      
      // 2. Determine Selected Year Start
      const selectedYearStart = parseInt(normalizedYear.split('-')[0], 10);

      const results = [];
      let totalFlagged = 0;

      // 3. Logic Branching
      if (batchStartYear === selectedYearStart) {
        // console.log(`[UoK Audit] Year 1 Context (${batch}) detected. Running Fail-Only Scan.`);

        const allStudents = await DegreeProgressAudit.findAll({
          where: {
            class_year: batch,
            ...cohortFilter,
            enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] }
          },
          attributes: ['student_id', 'student_name'],
          group: ['student_id', 'student_name'],
          raw: true
        });

        const audits = await DegreeProgressAudit.findAll({
          where: {
            class_year: batch,
            ...cohortFilter,
            enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] }
          },
          attributes: ['student_id', 'student_name', 'pe_group_name', 'course_code', 'grade_result', 'grade', 'my_term'],
          raw: true
        });

        let maxMyTerm = 1;
        const periodStr = req.body.period || '';
        if (periodStr.includes('Term-3') || periodStr.includes('Term-4') || periodStr.includes('Sem 2')) {
          maxMyTerm = 2;
        }

        const params = {
          year_context: 'year1',
          max_my_term: maxMyTerm,
        };

        const flaggedStudentsStr = await auditEngine.runUokAudit(JSON.stringify(audits), JSON.stringify(params));
        const flaggedStudents = JSON.parse(flaggedStudentsStr);

        for (const f of flaggedStudents) {
          const uok = UOKS.find(u => u.name === f.uok);
          if (uok) {
            await uok.model.upsert({
              student_id: f.student_id,
              student_name: f.student_name,
              batch,
              academic_year: normalizedYear,
              count_met: f.count,
              shortfall_detail: f.shortfall_detail,
              audit_date: new Date()
            });
            totalFlagged++;
            results.push({ studentId: f.student_id, studentName: f.student_name, uok: f.uok, count: f.count, shortfallDetail: f.shortfall_detail });
          }
        }
        
      } else {
        // Specific mode: only audit the selected year (no inclusive loop)
        // Across mode: loop from batch start to selected year
        const startYear = isSpecific ? selectedYearStart : batchStartYear;
        for (let y = startYear; y <= selectedYearStart; y++) {
          const loopYearStr = `${y}-${y + 1}`;
          const isYear1Str = `${batchStartYear}-${batchStartYear + 1}`;
          
          if (loopYearStr === isYear1Str) {
             const endOfYear1 = new Date(y + 1, 7, 31);
             const currentDate = new Date();
             if (currentDate > endOfYear1) {
               console.log(`[UoK Audit] Year 1 (${loopYearStr}) is COMPLETED. Running Global UoK Check...`);
               
               const audits = await DegreeProgressAudit.findAll({
                 where: {
                   class_year: batch,
                   ...cohortFilter,
                   enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] } 
                 },
                 attributes: ['student_id', 'student_name', 'pe_group_name', 'course_code', 'grade_result', 'grade'],
                 raw: true
               });

               const params = {
                 year_context: 'global',
                 max_my_term: 0,
               };

               const flaggedStudentsStr = await auditEngine.runUokAudit(JSON.stringify(audits), JSON.stringify(params));
               const flaggedStudents = JSON.parse(flaggedStudentsStr);

               for (const f of flaggedStudents) {
                 const uok = UOKS.find(u => u.name === f.uok);
                 if (uok) {
                   await uok.model.upsert({
                     student_id: f.student_id,
                     student_name: f.student_name,
                     batch,
                     academic_year: normalizedYear, 
                     count_met: f.count,
                     shortfall_detail: f.shortfall_detail,
                     audit_date: new Date()
                   });
                   totalFlagged++;
                   results.push({ studentId: f.student_id, studentName: f.student_name, uok: f.uok, count: f.count, shortfallDetail: f.shortfall_detail });
                 }
               }
             }
          }
        }
      }

      console.log(`[UoK Audit] Finished. Total Flagged Records: ${totalFlagged}.`);

      const uokCountsRes = await Promise.all(UOKS.map(async (uok) => {
        const count = await uok.model.count({ where: { batch, academic_year: normalizedYear } });
        return { uok: uok.name, flaggedCount: count };
      }));

      auditManager.updateProgress('UOK', batch, 100);
      res.json({ message: 'Audit completed', uokCounts: uokCountsRes, details: results });
    } catch (error) {
      console.error('[UoK Audit] CRTICIAL ERROR:', error);
      res.status(500).json({ message: 'Error triggering audit', error: error.message });
    } finally {
      if (isLocked) {
        auditManager.releaseLock('UOK', batch);
      }
    }
  },

  async getAuditData(req, res) {
    try {
      const { batch, academicYear, page = 1, limit = 100, search = '' } = req.query;
      if (!batch || !academicYear) return res.status(400).json({ message: 'Batch and Academic Year required' });

      // Normalize academicYear to ensure hyphen
      const normalizedYear = academicYear.replace(/[–—]/g, '-');

      // Calculate offset
      const offset = (parseInt(page) - 1) * parseInt(limit);
      const limitVal = parseInt(limit);

      // Prepare common where clause with normalized year
      const where = { 
        batch, 
        academic_year: normalizedYear 
      };
      if (search) {
        where.student_name = { [Op.iLike]: `%${search}%` };
      }

      // Fetch from ALL 5 tables
      const results = await Promise.all(UOKS.map(async (uok) => {
        const rows = await uok.model.findAll({
          where,
          attributes: ['student_id', 'student_name', 'batch', 'academic_year', 'count_met', 'shortfall_detail'],
          raw: true
        });
        return rows.map(r => ({ ...r, uok_name: uok.name }));
      }));

      // Flatten
      let allShortfalls = results.flat();

      // Sort by student_id
      allShortfalls.sort((a, b) => a.student_id.localeCompare(b.student_id));

      // Calculate Stats
      const stats = {
        totalShortfalls: allShortfalls.length,
        byCategory: {}
      };
      
      UOKS.forEach(u => stats.byCategory[u.name] = 0);
      allShortfalls.forEach(s => {
        stats.byCategory[s.uok_name]++;
      });

      // Apply Pagination
      const paginatedData = allShortfalls.slice(offset, offset + limitVal);

      res.json({
        data: paginatedData,
        stats,
        total: allShortfalls.length,
        page: parseInt(page),
        pages: Math.ceil(allShortfalls.length / limitVal)
      });
    } catch (error) {
      console.error('Error fetching UoK audit data:', error);
      res.status(500).json({ message: 'Error fetching audit data', error: error.message });
    }
  },
};

module.exports = uokAuditingController;