// server/controllers/uokAuditingController.js
const { Op } = require('sequelize');
const sequelize = require('../config/connection');
const DegreeProgressAudit = require('../models/DegreeProgressAudit');
const BatchAcademicYears = require('../models/BatchAcademicYears');
const UokLanguage = require('../models/UokLanguage');
const UokInformationTechnology = require('../models/UokInformationTechnology');
const UokEntrepreneurship = require('../models/UokEntrepreneurship');
const UokEthicsValues = require('../models/UokEthicsValues');
const UokProfessionalCommunication = require('../models/UokProfessionalCommunication');

const UOKS = [
  { name: 'Language & Communication Skills', model: UokLanguage },
  { name: 'Information Technology Skills', model: UokInformationTechnology },
  { name: 'Entrepreneurship & Innovation', model: UokEntrepreneurship },
  { name: 'Ethics & Values', model: UokEthicsValues },
  { name: 'Professional Communication Skills', model: UokProfessionalCommunication }
];

const uokAuditingController = {
  async getUniqueBatches(req, res) {
    try {
      const { search = '' } = req.query;
      const where = { class_year: { [Op.not]: null } };
      if (search) where.class_year = { [Op.iLike]: `%${search}%` };

      const batches = await DegreeProgressAudit.findAll({
        attributes: [[sequelize.fn('DISTINCT', sequelize.col('class_year')), 'class_year']],
        where,
        order: [['class_year', 'ASC']],
        raw: true
      });
      res.json(batches.map(b => b.class_year).filter(b => b));
    } catch (error) {
      console.error('Error fetching UoK unique batches:', error);
      res.status(500).json({ message: 'Error fetching batches', error: error.message });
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
      console.error('Error fetching UoK valid years:', error);
      res.status(500).json({ message: 'Error fetching years', error: error.message });
    }
  },

  async triggerUokAudit(req, res) {
    console.log('[UoK Audit] Triggered.', req.body);
    try {
      const { batch, academicYear } = req.body;
      if (!batch || !academicYear) return res.status(400).json({ message: 'Batch and Academic Year required' });

      const normalizedYear = academicYear.replace(/[–—]/g, '-');

      for (const uok of UOKS) {
         await sequelize.query(`TRUNCATE TABLE "app"."${uok.model.tableName}" RESTART IDENTITY CASCADE;`);
      }
      console.log(`[UoK Audit] Truncated tables for fresh run.`);

      const batchMatch = batch.match(/(20\d{2})/);
      if (!batchMatch) return res.status(400).json({ message: 'Invalid batch format' });
      const batchStartYear = parseInt(batchMatch[1], 10);
      const selectedYearStart = parseInt(normalizedYear.split('-')[0], 10);

      const results = [];
      let totalFlagged = 0;

      if (batchStartYear === selectedYearStart) {
        // --- YEAR 1 FAIL-ONLY SCAN ---
        console.log(`[UoK Audit] Year 1 Context detected for Batch: ${batch}. Running Fail-Only Scan (All Terms).`);

        const allStudents = await DegreeProgressAudit.findAll({
          where: {
            class_year: batch,
            enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] }
          },
          attributes: ['student_id', 'student_name'],
          group: ['student_id', 'student_name'],
          raw: true
        });

        const audits = await DegreeProgressAudit.findAll({
          where: {
            class_year: batch,
            enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] }
          },
          attributes: ['student_id', 'student_name', 'pe_group_name', 'course_code', 'grade_result'],
          raw: true
        });

        const studentMap = {};
        allStudents.forEach(s => {
          studentMap[s.student_id] = { name: s.student_name, uokData: {} };
          UOKS.forEach(u => { studentMap[s.student_id].uokData[u.name] = {}; });
        });

        for (const record of audits) {
          if (!record.pe_group_name || !studentMap[record.student_id]) continue;
          const uokName = record.pe_group_name.trim();
          const code = record.course_code;
          const grade = record.grade_result;
          if (studentMap[record.student_id].uokData[uokName]) {
            if (!studentMap[record.student_id].uokData[uokName][code]) {
              studentMap[record.student_id].uokData[uokName][code] = new Set();
            }
            studentMap[record.student_id].uokData[uokName][code].add(grade);
          }
        }

        for (const [studentId, data] of Object.entries(studentMap)) {
          for (const uok of UOKS) {
            const courses = data.uokData[uok.name];
            const failed = [];
            let clearedCount = 0;

            for (const [code, grades] of Object.entries(courses)) {
              const isCleared = grades.has('Pass') || grades.has(null);
              if (isCleared) clearedCount++;
              else if (grades.has('Fail')) failed.push(code);
            }

            if (failed.length > 0) {
              const shortfallDetail = `Failed: ${failed.join(', ')}`;
              await uok.model.upsert({
                student_id: studentId,
                student_name: data.name,
                batch,
                academic_year: normalizedYear,
                count_met: clearedCount,
                shortfall_detail: shortfallDetail,
                audit_date: new Date()
              });
              totalFlagged++;
              results.push({ studentId, studentName: data.name, uok: uok.name, count: clearedCount, shortfallDetail });
            }
          }
        }
      } else {
        // --- STANDARD MULTI-YEAR SCAN ---
        for (let y = batchStartYear; y <= selectedYearStart; y++) {
          const loopYearStr = `${y}-${y + 1}`;
          const isYear1Str = `${batchStartYear}-${batchStartYear + 1}`;
          
          if (loopYearStr === isYear1Str) {
             const endOfYear1 = new Date(y + 1, 7, 31);
             if (new Date() > endOfYear1) {
               console.log(`[UoK Audit] Year 1 is COMPLETED. Running Global UoK Check...`);
               
               const allStudents = await DegreeProgressAudit.findAll({
                 where: { class_year: batch, enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] } },
                 attributes: ['student_id', 'student_name'],
                 group: ['student_id', 'student_name'],
                 raw: true
               });

               const audits = await DegreeProgressAudit.findAll({
                 where: { class_year: batch, enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] } },
                 attributes: ['student_id', 'student_name', 'pe_group_name', 'course_code', 'grade_result'],
                 raw: true
               });

               const studentMap = {};
                allStudents.forEach(s => {
                  studentMap[s.student_id] = { student_name: s.student_name, uokPassed: {}, uokAttempted: {} };
                  UOKS.forEach(u => {
                    studentMap[s.student_id].uokPassed[u.name] = new Set();
                    studentMap[s.student_id].uokAttempted[u.name] = new Set();
                  });
                });

                for (const record of audits) {
                  if (!record.pe_group_name || !studentMap[record.student_id]) continue;
                  const uokName = record.pe_group_name.trim();
                  const student = studentMap[record.student_id];
                  if (student.uokPassed[uokName]) {
                    student.uokAttempted[uokName].add(record.course_code);
                    if (record.grade_result === 'Pass' || record.grade_result === null) {
                      student.uokPassed[uokName].add(record.course_code);
                    }
                  }
                }

                for (const [studentId, data] of Object.entries(studentMap)) {
                  for (const uok of UOKS) {
                    const passedSet = data.uokPassed[uok.name];
                    const count = passedSet.size;
                    if (count < 2) {
                      const failed = [...data.uokAttempted[uok.name]].filter(code => !passedSet.has(code));
                      const shortfallDetail = failed.length > 0 ? `Failed: ${failed.join(', ')}` : 'NOT COMPLETED';
                      await uok.model.upsert({
                        student_id: studentId, student_name: data.student_name, batch,
                        academic_year: normalizedYear, count_met: count,
                        shortfall_detail: shortfallDetail, audit_date: new Date()
                      });
                      totalFlagged++;
                      results.push({ studentId, studentName: data.student_name, uok: uok.name, count, shortfallDetail });
                    }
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

      res.json({ message: 'Audit completed', uokCounts: uokCountsRes, details: results });
    } catch (error) {
      console.error('[UoK Audit] CRITICAL ERROR:', error);
      res.status(500).json({ message: 'Error triggering audit', error: error.message });
    }
  },

  async getAuditData(req, res) {
    try {
      const { batch, academicYear, page = 1, limit = 100, search = '' } = req.query;
      if (!batch || !academicYear) return res.status(400).json({ message: 'Batch and Academic Year required' });

      const normalizedYear = academicYear.replace(/[–—]/g, '-');
      const offset = (parseInt(page) - 1) * parseInt(limit);
      const limitVal = parseInt(limit);

      const where = { batch, academic_year: normalizedYear };
      if (search) where.student_name = { [Op.iLike]: `%${search}%` };

      const results = await Promise.all(UOKS.map(async (uok) => {
        const rows = await uok.model.findAll({
          where,
          attributes: ['student_id', 'student_name', 'batch', 'academic_year', 'count_met', 'shortfall_detail'],
          raw: true
        });
        return rows.map(r => ({ ...r, uok_name: uok.name }));
      }));

      let allShortfalls = results.flat();
      allShortfalls.sort((a, b) => a.student_name.localeCompare(b.student_name));

      const stats = { totalShortfalls: allShortfalls.length, byCategory: {} };
      UOKS.forEach(u => stats.byCategory[u.name] = 0);
      allShortfalls.forEach(s => { stats.byCategory[s.uok_name]++; });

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