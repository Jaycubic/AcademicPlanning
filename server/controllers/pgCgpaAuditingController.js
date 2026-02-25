// server/controllers/pgCgpaAuditingController.js
// PG Controller for CGPA auditing: uniques, filter intelligence, trigger audit

const { Op, fn, col } = require('sequelize');
const sequelize = require('../config/connection');
const PgDegreeProgressAudit = require('../models/PgDegreeProgressAudit');
const PgAcademicYears = require('../models/PgAcademicYears');
const PgCgpaShortfall = require('../models/PgCgpaShortfall');
const { getAuditManager } = require('../utils/AuditManager');

const pgCgpaAuditingController = {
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

  async triggerCgpaAudit(req, res) {
    const { batch } = req.body;
    if (!batch) {
      return res.status(400).json({ message: 'Batch is required for audit' });
    }

    const auditManager = getAuditManager();
    let isLocked = false;

    try {
      if (!auditManager.acquireLock('PG_CGPA', batch)) {
        return res.status(409).json({ message: 'An audit for this batch is already in progress.' });
      }
      isLocked = true;

      // Safe Truncate for PG
      await sequelize.query('TRUNCATE TABLE "app"."pg_cgpashortfall" RESTART IDENTITY CASCADE;');

      console.log(`[PG CGPA Audit] Starting audit for batch: "${batch}"`);
      // Step 1: Fetch ALL relevant records for the batch
      const audits = await PgDegreeProgressAudit.findAll({
        where: {
          class_year: batch,
          enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] },
        },
        attributes: [
          'student_id',
          'student_name',
          'cumulative_gpa',
          'my_term',
          'course_offering_id',
          'term_name',
          'enrollment_status'
        ],
        raw: true,
      });

      console.log(`[PG CGPA Audit] Fetched ${audits.length} total records for batch: "${batch}"`);
      if (audits.length === 0) {
        // Double check without status filter
        const totalCount = await PgDegreeProgressAudit.count({ where: { class_year: batch } });
        console.log(`[PG CGPA Audit] Records without enrollment status filter: ${totalCount}`);
        return res.json({ message: 'PG CGPA audit completed - No records found', flaggedCount: 0, flaggedStudents: [] });
      }

      const periodRegex = /(TERM|SEM)(\d+)/i;
      const getRecordPeriod = (r) => {
        if (!r.course_offering_id) return null;
        if (r.course_offering_id.startsWith('PUTERM') || r.course_offering_id.startsWith('PUSEM')) return null;
        const match = r.course_offering_id.match(periodRegex);
        if (match) {
          const pType = match[1].toUpperCase().startsWith('SEM') ? 'Sem' : 'Term';
          const pNum = parseInt(match[2]);
          return `${pType}-${pNum}`;
        }
        return null;
      };

      for (const record of audits) {
        if (!studentMap[record.student_id]) {
          studentMap[record.student_id] = {
            student_name: record.student_name,
            records: [],
            maxMyTerm: 0,
            latestRecord: null
          };
        }
        const termVal = parseInt(record.my_term ? record.my_term.toString().replace(/\D/g, '') : '0');
        studentMap[record.student_id].records.push(record);
        if (!isNaN(termVal) && termVal > studentMap[record.student_id].maxMyTerm) {
          studentMap[record.student_id].maxMyTerm = termVal;
          studentMap[record.student_id].latestRecord = record;
        }
      }
      console.log(`[PG CGPA Audit] Grouped into ${Object.keys(studentMap).length} students.`);

      let flaggedCount = 0;
      const results = [];
      const studentEntries = Object.entries(studentMap);
      const totalStudents = studentEntries.length;

      for (let i = 0; i < totalStudents; i++) {
        const [studentId, data] = studentEntries[i];
        if (i % 10 === 0 || i === totalStudents - 1) {
          auditManager.updateProgress('PG_CGPA', batch, (i / totalStudents) * 100);
        }

        const { maxMyTerm, records, student_name, latestRecord } = data;
        if (maxMyTerm === 0) continue;

        let detectedYear = 'N/A';
        if (latestRecord && latestRecord.term_name) {
          const yearMatch = latestRecord.term_name.match(/^(\d{4}\/\d{2})/);
          if (yearMatch) {
            detectedYear = yearMatch[1].replace('/', '-');
          } else {
            detectedYear = latestRecord.term_name;
          }
        }

        let chain = [];
        switch (maxMyTerm) {
          case 1: chain = ['Term-2', 'Term-1']; break;
          case 2: chain = ['Term-4', 'Term-3']; break;
          case 3: chain = ['Internship-1', 'Term-4']; break;
          case 4: chain = ['Sem-3', 'Internship-1', 'Term-4']; break;
          case 5: chain = ['Sem-4', 'Sem-3']; break;
          case 6: chain = ['Internship-2', 'Sem-4']; break;
          case 7: chain = ['Sem-5', 'Internship-2']; break;
          case 8: chain = ['Sem-6', 'Sem-5']; break;
          case 9: chain = ['Sem-7', 'Sem-6']; break;
          case 10: chain = ['Sem-8', 'Sem-7']; break;
          default:
            chain = [`Sem-${maxMyTerm}`, `Sem-${maxMyTerm - 1}`];
            break;
        }

        let foundGpa = null;
        let foundPeriod = null;

        for (const targetPeriod of chain) {
          let relevantRecord = null;
          if (targetPeriod.startsWith('Internship')) {
            const targetMyTerm = targetPeriod === 'Internship-1' ? '3' : '6';
            relevantRecord = records.find(r => r.my_term === targetMyTerm && r.cumulative_gpa != null);
          } else {
            relevantRecord = records.find(r => {
              const parsed = getRecordPeriod(r);
              return parsed === targetPeriod && r.cumulative_gpa != null;
            });
          }
          if (relevantRecord) {
            foundGpa = parseFloat(relevantRecord.cumulative_gpa);
            foundPeriod = targetPeriod;
            break;
          }
        }

        if (foundGpa === null) {
          const sortedByTerm = records
            .filter(r => r.cumulative_gpa != null && r.cumulative_gpa !== '')
            .sort((a, b) => parseInt(b.my_term) - parseInt(a.my_term));
          if (sortedByTerm.length > 0) {
            foundGpa = parseFloat(sortedByTerm[0].cumulative_gpa);
            foundPeriod = getRecordPeriod(sortedByTerm[0]) || `Term-${sortedByTerm[0].my_term}`;
            console.log(`[PG CGPA Audit] ${studentId} found via fallback: ${foundGpa} (${foundPeriod})`);
          } else {
            // console.log(`[PG CGPA Audit] ${studentId} skipped: No valid GPA records found.`);
          }
        }

        if (foundGpa !== null && !isNaN(foundGpa)) {
          if (foundGpa < 5.00) {
            await PgCgpaShortfall.upsert({
              student_id: studentId,
              student_name: student_name,
              batch,
              academic_year: detectedYear,
              period: foundPeriod || 'Unknown',
              cumulative_gpa: foundGpa,
            });
            flaggedCount++;
            results.push({ student_id: studentId, student_name, gpa: foundGpa, period: foundPeriod });
          }
        }
      }

      auditManager.updateProgress('PG_CGPA', batch, 100);
      res.json({ message: 'PG CGPA audit completed', flaggedCount, flaggedStudents: results });
    } catch (error) {
      console.error('[PG CGPA Audit] CRITICAL ERROR:', error);
      res.status(500).json({ message: 'Error triggering audit', error: error.message });
    } finally {
      if (isLocked) {
        auditManager.releaseLock('PG_CGPA', batch);
      }
    }
  },

  async getAuditData(req, res) {
    try {
      const { batch, academicYear, period, page = 1, limit = 100, search = '', sortBy = 'student_id', sortOrder = 'ASC' } = req.query;
      const where = {};
      if (batch) where.batch = batch;
      if (search) {
        where[Op.or] = [
          { student_name: { [Op.iLike]: `%${search}%` } },
          { student_id: { [Op.iLike]: `%${search}%` } }
        ];
      }
      const totalCount = await PgCgpaShortfall.count({
        where,
        distinct: true,
        col: 'student_id'
      });
      const offset = (parseInt(page) - 1) * parseInt(limit);
      const rows = await PgCgpaShortfall.findAll({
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
      console.error('Error fetching PG CGPA audit data:', error);
      res.status(500).json({ message: 'Error fetching audit data', error: error.message });
    }
  },
};

module.exports = pgCgpaAuditingController;
