// server/controllers/cgpaAuditingController.js
// Controller for CGPA auditing: uniques, filter intelligence, trigger audit

const { Op, fn, col } = require('sequelize');
const sequelize = require('../../../config/connection');
const DegreeProgressAudit = require('../../../models/DegreeProgressAudit');
const BatchAcademicYears = require('../../../models/BatchAcademicYears');
const CgpaShortfall = require('../../../models/CgpaShortfall');
const { getAuditManager } = require('../../../utils/AuditManager');
const auditEngine = require('../../../service/audit/auditEngine');
const { buildCohortFilter } = require('../../../utils/cohortFilter');

const cgpaAuditingController = {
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

  getMyTermRange(yearIndex, period) {
    // Helper to compute my_term min/max for the period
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

  async triggerCgpaAudit(req, res) {
    // console.log('[CGPA Audit] Triggered (Auto-Detect Mode).', req.body);
    const { batch, fourthYearIds, cohortMode, auditMode, academicYear, period } = req.body;
    if (!batch) {
      return res.status(400).json({ message: 'Batch is required for audit' });
    }
    const cohortFilter = buildCohortFilter(fourthYearIds, cohortMode || 'include');
    const isSpecific = auditMode === 'specific';

    const auditManager = getAuditManager();
    let isLocked = false;

    try {
      if (!(await auditManager.acquireLock('CGPA', batch))) {
        return res.status(409).json({ message: 'An audit for this batch is already in progress.' });
      }
      isLocked = true;

      // Safe Truncate
      await sequelize.query('TRUNCATE TABLE "app"."cgpashortfall" RESTART IDENTITY CASCADE;');
      console.log(`[CGPA Audit] Truncated tables for fresh run.`);

      // Step 1: Fetch relevant records for the batch
      const queryWhere = {
        class_year: batch,
        ...cohortFilter,
        enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] },
      };

      // Specific mode: restrict to only the selected period's my_term range
      if (isSpecific && period && academicYear) {
        const batchInfo = await BatchAcademicYears.findOne({ where: { batch } });
        if (batchInfo) {
          const validYears = batchInfo.valid_academic_years;
          const yearIndex = validYears.indexOf(academicYear);
          if (yearIndex !== -1) {
            const { minTerm, maxTerm } = cgpaAuditingController.getMyTermRange(yearIndex, period);
            const termValues = [];
            for (let t = minTerm; t <= maxTerm; t++) {
              termValues.push(String(t));
            }
            queryWhere.my_term = { [Op.in]: termValues };
            console.log(`[CGPA Audit] Specific mode: filtering my_term to [${minTerm}, ${maxTerm}] for period ${period}`);
          }
        }
      }

      const audits = await DegreeProgressAudit.findAll({
        where: queryWhere,
        attributes: [
          'student_id',
          'student_name',
          'cumulative_gpa',
          'my_term',
          'course_offering_id',
          'term_name' // Critical for extracting Academic Year
        ],
        raw: true,
      });

      if (audits.length === 0) {
        console.log(`[CGPA Audit] No records found for batch ${batch}.`);
        return res.json({ message: 'CGPA audit completed', flaggedCount: 0, flaggedStudents: [] });
      }

      // Steps 2-3: Run parallel Rust audit engine ─────────────────────────────
      // Rust groups students, walks the priority GPA chain, and returns only
      // the flagged entries.  Node.js upserts results back to Sequelize.
      auditManager.updateProgress('CGPA', batch, 10);
      const rustResult = JSON.parse(
        await auditEngine.runCgpaAudit(
          JSON.stringify(audits),
          JSON.stringify({ batch })
        )
      );
      auditManager.updateProgress('CGPA', batch, 85);

      let flaggedCount = 0;
      const results = [];
      for (const f of rustResult) {
        await CgpaShortfall.upsert({
          student_id:     f.student_id,
          student_name:   f.student_name,
          batch,
          academic_year:  f.academic_year,
          period:         f.period,
          cumulative_gpa: f.gpa,
        });
        flaggedCount++;
        results.push({ student_id: f.student_id, student_name: f.student_name, gpa: f.gpa, period: f.period });
      }

      console.log(`[CGPA Audit] Finished. Flagged: ${flaggedCount}`);
      auditManager.updateProgress('CGPA', batch, 100);
      res.json({ message: 'CGPA audit completed', flaggedCount, flaggedStudents: results });
    } catch (error) {
      console.error('[CGPA Audit] CRITICAL ERROR:', error);
      res.status(500).json({ message: 'Error triggering audit', error: error.message });
    } finally {
      if (isLocked) {
        auditManager.releaseLock('CGPA', batch);
      }
    }
  },

  async getAuditData(req, res) {
    try {
      const { batch, academicYear, period, page = 1, limit = 100, search = '' } = req.query;

      const where = {};
      if (batch) where.batch = batch;
      // Logic Update: Do NOT filter by academicYear or period for fetching.
      // Since the audit auto-detects these values, they may not match the dropdowns.
      // We want to show ALL shortfalls found for this batch.
      // if (academicYear) where.academic_year = academicYear; 
      // if (period) where.period = period;

      if (search) {
        where.student_name = { [Op.iLike]: `%${search}%` };
      }

      const totalCount = await CgpaShortfall.count({
        where,
        distinct: true,
        col: 'student_id'
      });
      const offset = (parseInt(page) - 1) * parseInt(limit);

      const rows = await CgpaShortfall.findAll({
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
      console.error('Error fetching CGPA audit data:', error);
      res.status(500).json({ message: 'Error fetching audit data', error: error.message });
    }
  },
};

module.exports = cgpaAuditingController;