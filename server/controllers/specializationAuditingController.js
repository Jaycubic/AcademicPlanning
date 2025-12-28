// server/controllers/specializationAuditingController.js
// Controller for Specialization auditing: uniques, filter intelligence, trigger audit

const { Op, fn, col } = require('sequelize');
const sequelize = require('../config/connection');
const DegreeProgressAudit = require('../models/DegreeProgressAudit');
const BatchAcademicYears = require('../models/BatchAcademicYears');
const MandatoryCoursesCache = require('../models/MandatoryCoursesCache');
const SpecializationMajorShortfall = require('../models/SpecializationMajorShortfall');
const SpecializationMinorShortfall = require('../models/SpecializationMinorShortfall');

const specializationAuditingController = {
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
      if (yearIndex === 0) {
        // Year 1: No specialization, but return empty or message
        return res.json([]);
      } else {
        const semNum = (yearIndex * 2) + 1;
        periods = [`Sem ${semNum}`, `Sem ${semNum + 1}`];
      }

      res.json(periods);
    } catch (error) {
      console.error('Error fetching valid periods:', error);
      res.status(500).json({ message: 'Error fetching valid periods', error: error.message });
    }
  },

  getMyTermRange(yearIndex, period) {
    let minTerm, maxTerm;
    if (period.startsWith('Sem ')) {
      const semNum = parseInt(period.split(' ')[1]);
      minTerm = (semNum - 1) * 2 + 1;
      maxTerm = minTerm + 1;
    } else {
      throw new Error('Invalid period format');
    }
    return { minTerm, maxTerm };
  },

  normalizeSemester(semester) {
    // Normalize 'Sem 3', 'Sem-3', 'Sem3' to 'Sem 3'
    return semester.replace(/^(Sem\s*-?\s*)?(\d+)$/, 'Sem $2').trim();
  },

  async getMandatoryCourses(batch, academicYear, semester, specialization, category) {
    const normalizedSem = this.normalizeSemester(semester);
    const cache = await MandatoryCoursesCache.findOne({
      where: {
        batch,
        academic_year: academicYear,
        semester: normalizedSem,
        specialization,
        category,
      },
    });
    return cache ? cache.mandatory_courses : [];
  },

  async triggerSpecializationAudit(req, res) {
    try {
      const { batch, academicYear, semester } = req.body;
      if (!batch || !academicYear || !semester) {
        return res.status(400).json({ message: 'Batch, academicYear, and semester required for audit' });
      }

      const batchInfo = await BatchAcademicYears.findOne({ where: { batch } });
      if (!batchInfo) return res.status(404).json({ message: 'Batch not found' });

      // SAFE TRUNCATE: Clear existing records for this scope before processing
      await SpecializationMajorShortfall.destroy({
        where: { batch, academic_year: academicYear, semester }
      });
      await SpecializationMinorShortfall.destroy({
        where: { batch, academic_year: academicYear, semester }
      });

      const validYears = batchInfo.valid_academic_years;
      const yearIndex = validYears.indexOf(academicYear);
      if (yearIndex === 0) {
        // Year 1: No auditing
        return res.json({ message: 'No specialization audit for Year 1', flaggedMajor: 0, flaggedMinor: 0 });
      }
      if (yearIndex === -1) return res.status(400).json({ message: 'Invalid academic year for batch' });

      const { minTerm, maxTerm } = this.getMyTermRange(yearIndex, semester);

      // Get students and their majors/minors
      const students = await DegreeProgressAudit.findAll({
        where: {
          class_year: batch,
          enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] },
        },
        attributes: ['student_id', 'student_name', 'major', 'minor'],
        group: ['student_id', 'student_name', 'major', 'minor'],
        raw: true,
      });

      let majorFlagged = 0, minorFlagged = 0;
      const majorResults = [], minorResults = [];

      for (const student of students) {
        const { student_id, student_name, major, minor } = student;

        // Get student's specialization courses in period
        const specCourses = await DegreeProgressAudit.findAll({
          where: {
            student_id,
            pe_group_name: 'Specialization Courses',
            my_term: { [Op.between]: [minTerm, maxTerm] },
          },
          attributes: ['course_code', 'grade_result'],
          raw: true,
        });

        const enrolledCourses = new Set(specCourses.map(c => c.course_code));
        const grades = {};
        specCourses.forEach(c => {
          grades[c.course_code] = c.grade_result;
        });

        // Major Audit
        if (major && major !== 'Undeclared Major') {
          const mandatory = await this.getMandatoryCourses(batch, academicYear, semester, major, 'Major');
          if (mandatory.length > 0) {
            const missing = mandatory.filter(code => !enrolledCourses.has(code));
            const failed = mandatory
              .filter(code => enrolledCourses.has(code) && grades[code] && grades[code] !== 'Pass')
              .map(code => code);

            if (missing.length > 0 || failed.length > 0) {
              await SpecializationMajorShortfall.upsert({
                student_id,
                student_name,
                batch,
                academic_year: academicYear,
                semester,
                major,
                missing_courses: missing,
                failed_courses: failed,
              });
              majorFlagged++;
              majorResults.push({ student_id, student_name, major, missing_courses: missing, failed_courses: failed });
            }
          }
        }

        // Minor Audit
        if (minor && minor !== 'Undeclared Minor') {
          const mandatory = await this.getMandatoryCourses(batch, academicYear, semester, minor, 'Minor');
          if (mandatory.length > 0) {
            const missing = mandatory.filter(code => !enrolledCourses.has(code));
            const failed = mandatory
              .filter(code => enrolledCourses.has(code) && grades[code] && grades[code] !== 'Pass')
              .map(code => code);

            if (missing.length > 0 || failed.length > 0) {
              await SpecializationMinorShortfall.upsert({
                student_id,
                student_name,
                batch,
                academic_year: academicYear,
                semester,
                minor,
                missing_courses: missing,
                failed_courses: failed,
              });
              minorFlagged++;
              minorResults.push({ student_id, student_name, minor, missing_courses: missing, failed_courses: failed });
            }
          }
        }
      }

      res.json({
        message: 'Specialization audit completed',
        flaggedMajor: majorFlagged,
        flaggedMinor: minorFlagged,
        majorResults,
        minorResults,
      });
    } catch (error) {
      console.error('Error triggering specialization audit:', error);
      res.status(500).json({ message: 'Error triggering audit', error: error.message });
    }
  },

  async getAuditData(req, res) {
    try {
      const { type, batch, academicYear, semester, page = 1, limit = 100, search = '' } = req.query;
      
      if (!type) {
         // If no type specified, maybe return stats? Or default?
         // For now, require type or handle both if needed. 
         // But pagination works best on one table.
         return res.status(400).json({ message: 'Type (major/minor) required for pagination' });
      }

      let model;
      if (type === 'major') model = SpecializationMajorShortfall;
      else if (type === 'minor') model = SpecializationMinorShortfall;
      else return res.status(400).json({ message: 'Invalid type' });

      const where = {};
      if (batch) where.batch = batch;
      if (academicYear) where.academic_year = academicYear;
      if (semester) where.semester = semester;
      
      if (search) {
        where.student_name = { [Op.iLike]: `%${search}%` };
      }

      const totalCount = await model.count({ where });
      const offset = (parseInt(page) - 1) * parseInt(limit);
      
      const rows = await model.findAll({
        where,
        order: [['student_name', 'ASC']],
        limit: parseInt(limit),
        offset,
        raw: true
      });

      // Also fetch total counts for both for the stats cards
      // This is efficient enough
      const majorCount = await SpecializationMajorShortfall.count({ where: { batch, academic_year: academicYear, semester } });
      const minorCount = await SpecializationMinorShortfall.count({ where: { batch, academic_year: academicYear, semester } });

      res.json({
        data: rows,
        stats: { 
            totalShortfalls: totalCount,
            majorCount,
            minorCount
        },
        total: totalCount,
        page: parseInt(page),
        pages: Math.ceil(totalCount / parseInt(limit))
      });
    } catch (error) {
      console.error('Error fetching specialization audit data:', error);
      res.status(500).json({ message: 'Error fetching audit data', error: error.message });
    }
  },
};

module.exports = specializationAuditingController;