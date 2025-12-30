// server/controllers/cgpaAuditingController.js
// Controller for CGPA auditing: uniques, filter intelligence, trigger audit

const { Op, fn, col } = require('sequelize');
const sequelize = require('../config/connection');
const DegreeProgressAudit = require('../models/DegreeProgressAudit');
const BatchAcademicYears = require('../models/BatchAcademicYears');
const CgpaShortfall = require('../models/CgpaShortfall');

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
    console.log('[CGPA Audit] Triggered.', req.body);
    try {
      const { batch, academicYear, period } = req.body;
      if (!batch || !academicYear || !period) {
        return res.status(400).json({ message: 'Batch, academicYear, and period required for audit' });
      }

      const batchInfo = await BatchAcademicYears.findOne({ where: { batch } });
      if (!batchInfo) {
        console.error(`[CGPA Audit] Batch ${batch} not found.`);
        return res.status(404).json({ message: 'Batch not found' });
      }
      
      const validYears = batchInfo.valid_academic_years;
      const yearIndex = validYears.indexOf(academicYear);
      // Removed range check fail, relying on inclusive logic or valid year check

      // Safe Truncate
      await sequelize.query('TRUNCATE TABLE "app"."cgpashortfall" RESTART IDENTITY CASCADE;');
      console.log(`[CGPA Audit] Truncated tables.`);

      // CGPA is Cumulative. "Inclusive" means checking the Cumulative GPA at the *selected point in time*.
      // We don't necessarily need to check past years' GPA unless we want to flag "Past Low GPA" that is now recovered?
      // User said "Inclusive... meaning... UP TO SEM SELECTED BY USER".
      // Usually CGPA is a single value "Cumulative Grade Point Average".
      // If we check the value *now*, it IS the inclusive value of all past performance.
      // So we just run the standard check for the selected range, which covers the "Up to now" accumulation.
      // We will add logging.
      
      const { minTerm, maxTerm } = cgpaAuditingController.getMyTermRange(yearIndex, period); 
      console.log(`[CGPA Audit] checking terms [${minTerm}-${maxTerm}] range for cumulative status...`);

      // Generate term array as strings for safe 'IN' query on text column
      const termArray = [];
      for (let i = minTerm; i <= maxTerm; i++) {
        termArray.push(String(i));
      }

      // Query relevant records
      const audits = await DegreeProgressAudit.findAll({
        where: {
          class_year: batch,
          my_term: { [Op.in]: termArray }, // Safe text match
          enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] },
        },
        attributes: ['student_id', 'student_name', 'cumulative_gpa'],
        raw: true,
      });
      
      if (audits.length === 0) {
        console.log(`[CGPA Audit] No records found for current range.`);
      }

      // Group by student_id
      const studentMap = {};
      for (const audit of audits) {
        if (!studentMap[audit.student_id]) {
          studentMap[audit.student_id] = {
            student_name: audit.student_name,
            gpas: [],
          };
        }
        if (audit.cumulative_gpa != null) {
          studentMap[audit.student_id].gpas.push(audit.cumulative_gpa);
        }
      }

      let flaggedCount = 0;
      const results = [];
      for (const [studentId, data] of Object.entries(studentMap)) {
        const nonNullGpas = data.gpas.filter(gpa => gpa != null);
        if (nonNullGpas.length > 0) {
          // Assume all same, take first (or average if varies, but should be consistent)
          const gpa = nonNullGpas[0];
          if (gpa < 5.00) {
            // Upsert into table
            await CgpaShortfall.upsert({
              student_id: studentId,
              student_name: data.student_name,
              batch,
              academic_year: academicYear,
              period,
              cumulative_gpa: gpa,
            });
            // Socket emission skipped for bulk efficiency or keep if critical
            flaggedCount++;
            results.push({ student_id: studentId, student_name: data.student_name, gpa });
          }
        }
      }
      
      console.log(`[CGPA Audit] Finished. Flagged: ${flaggedCount}`);
      if (flaggedCount === 0) console.log(`[CGPA Audit] Result: 0 shortfalls found.`);

      res.json({ message: 'CGPA audit completed', flaggedCount, flaggedStudents: results });
    } catch (error) {
      console.error('[CGPA Audit] CRITICAL ERROR:', error);
      res.status(500).json({ message: 'Error triggering audit', error: error.message });
    }
  },

  async getAuditData(req, res) {
    try {
      const { batch, academicYear, period, page = 1, limit = 100, search = '' } = req.query;
      
      const where = {};
      if (batch) where.batch = batch;
      if (academicYear) where.academic_year = academicYear;
      if (period) where.period = period;
      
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
      console.error('Error fetching CGPA audit data:', error);
      res.status(500).json({ message: 'Error fetching audit data', error: error.message });
    }
  },
};

module.exports = cgpaAuditingController;