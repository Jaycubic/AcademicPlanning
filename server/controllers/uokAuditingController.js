// server/controllers/uokAuditingController.js
// Controller for UoK auditing: uniques, filter intelligence, trigger audit

const { Op, fn, col } = require('sequelize');
const sequelize = require('../config/connection');
const DegreeProgressAudit = require('../models/DegreeProgressAudit');
const BatchAcademicYears = require('../models/BatchAcademicYears');
const { performUokAuditing } = require('../service/uokAuditingCron');  // For on-demand
// Assume UoK models imported as needed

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

  async triggerUokAudit(req, res) {
    try {
      const { batch, academicYear, period } = req.body;  // Filters
      if (!batch) return res.status(400).json({ message: 'Batch required for audit' });

      // Perform audit for specific filters (logic mirrors cron, but filtered)
      await performUokAuditing(batch, academicYear);  // Ignore period for now, as audit is year-based

      // After audit, fetch flagged students per UoK (example: return counts or data)
      // For full response, query UoK tables
      const uokCounts = await Promise.all(UOKS.map(async (uok) => {
        const count = await uok.model.count({ where: { batch, academic_year: academicYear || { [Op.not]: null } } });
        return { uok: uok.name, flaggedCount: count };
      }));

      res.json({ message: 'Audit completed', uokCounts });
    } catch (error) {
      console.error('Error triggering UoK audit:', error);
      res.status(500).json({ message: 'Error triggering audit', error: error.message });
    }
  },

  async getFlaggedStudents(req, res) {
    try {
      const { uok, batch, academicYear } = req.query;
      if (!uok || !batch) return res.status(400).json({ message: 'UoK and batch required' });

      let model;
      switch (uok) {
        case 'UoK - Fine & Performing Arts': model = UokFinePerformingArts; break;
        case 'UoK - Humanities': model = UokHumanities; break;
        case 'UoK - Physical & Natural Sciences': model = UokPhysicalNaturalSciences; break;
        case 'UoK - Global Studies': model = UokGlobalStudies; break;
        case 'UoK - Social Sciences': model = UokSocialSciences; break;
        default: return res.status(400).json({ message: 'Invalid UoK' });
      }

      const where = { batch };
      if (academicYear) where.academic_year = academicYear;

      const students = await model.findAll({ where, order: [['student_name', 'ASC']] });
      res.json(students);
    } catch (error) {
      console.error('Error fetching flagged students:', error);
      res.status(500).json({ message: 'Error fetching flagged students', error: error.message });
    }
  },
};

module.exports = uokAuditingController;