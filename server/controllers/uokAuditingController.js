// server/controllers/uokAuditingController.js
// Controller for UoK auditing: uniques, filter intelligence, trigger audit

const { Op, fn, col } = require('sequelize');
const sequelize = require('../config/connection');
const DegreeProgressAudit = require('../models/DegreeProgressAudit');
const BatchAcademicYears = require('../models/BatchAcademicYears');
const { performUokAuditing } = require('../service/uokAuditingCron');
const UokFinePerformingArts = require('../models/UokFinePerformingArts');
const UokHumanities = require('../models/UokHumanities');
const UokPhysicalNaturalSciences = require('../models/UokPhysicalNaturalSciences');
const UokGlobalStudies = require('../models/UokGlobalStudies');
const UokSocialSciences = require('../models/UokSocialSciences');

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
    console.log('[UoK Audit] Triggered.', req.body);
    try {
      const { batch, academicYear, period } = req.body;
      if (!batch || !academicYear) return res.status(400).json({ message: 'Batch and Academic Year required' });

      // Normalize academic year
      const normalizedYear = academicYear.replace(/[–—]/g, '-');

      // Safe Truncate First (Clean start)
      for (const uok of UOKS) {
         await sequelize.query(`TRUNCATE TABLE "app"."${uok.model.tableName}" RESTART IDENTITY CASCADE;`);
      }
      console.log(`[UoK Audit] Truncated tables for fresh run.`);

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
        console.log(`[UoK Audit] Year 1 Context (${batch}) detected. Running Fail-Only Scan.`);

        // Fetch all active students
        const allStudents = await DegreeProgressAudit.findAll({
          where: {
            class_year: batch,
            enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] }
          },
          attributes: ['student_id', 'student_name'],
          group: ['student_id', 'student_name'],
          raw: true
        });

        // Fetch all UoK records for this batch
        const audits = await DegreeProgressAudit.findAll({
          where: {
            class_year: batch,
            enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] }
          },
          attributes: ['student_id', 'student_name', 'pe_group_name', 'course_code', 'grade_result', 'my_term'],
          raw: true
        });

        // Determine maxMyTerm based on period
        let maxMyTerm = 1;
        const periodStr = req.body.period || '';
        if (periodStr.includes('Term-3') || periodStr.includes('Term-4') || periodStr.includes('Sem 2')) {
          maxMyTerm = 2;
        }

        // Initialize Map
        const studentMap = {};
        allStudents.forEach(s => {
          studentMap[s.student_id] = {
            name: s.student_name,
            uokData: {}, // courseCode -> { allGrades: Set, gradesInRange: Set }
            maxTermInRecords: 0
          };
          UOKS.forEach(u => {
            studentMap[s.student_id].uokData[u.name] = {}; 
          });
        });

        // Populate Data
        for (const record of audits) {
          if (!record.pe_group_name || !studentMap[record.student_id]) continue;
          
          const uokName = record.pe_group_name.trim();
          const student = studentMap[record.student_id];
          const termVal = parseInt(record.my_term) || 0;
          if (termVal > student.maxTermInRecords) student.maxTermInRecords = termVal;

          const code = record.course_code;
          const grade = record.grade_result;

          if (student.uokData[uokName]) {
            if (!student.uokData[uokName][code]) {
              student.uokData[uokName][code] = { allGrades: new Set(), gradesInRange: new Set() };
            }
            student.uokData[uokName][code].allGrades.add(grade);
            if (termVal <= maxMyTerm) {
              student.uokData[uokName][code].gradesInRange.add(grade);
            }
          }
        }

        // Evaluate Failures
        for (const [studentId, data] of Object.entries(studentMap)) {
          // Repeater check: if student has terms > 2, look at ALL terms
          const isRepeater = data.maxTermInRecords > 2;

          for (const uok of UOKS) {
            const courses = data.uokData[uok.name];
            const failed = [];
            let clearedCount = 0;

            for (const [code, info] of Object.entries(courses)) {
               // Determine scope
               const gradesToConsider = isRepeater ? info.allGrades : info.gradesInRange;

               // Check if Cleared ANYWHERE (Pass or Null/Enrolled)
               const isCleared = info.allGrades.has('Pass') || info.allGrades.has(null);
               
               if (isCleared) {
                  clearedCount++;
               } else {
                  // If has a fail in scope and never cleared it
                  if (gradesToConsider.has('Fail')) {
                    failed.push(code);
                  }
               }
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
        console.log(`[UoK Audit] Year 1 Fail-Only Scan Done. Flagged: ${totalFlagged} issues.`);

      } else {
        // Existing Logic: Inclusive Loop from Batch Start Year UP TO Selected Year
        for (let y = batchStartYear; y <= selectedYearStart; y++) {
          const loopYearStr = `${y}-${y + 1}`;
          console.log(`[UoK Audit] Checking range: ${loopYearStr}...`);

          const isYear1Str = `${batchStartYear}-${batchStartYear + 1}`;
          
          // Logic: specific UoK check begins after Year 1 completion
          if (loopYearStr === isYear1Str) {
             const endOfYear1 = new Date(y + 1, 7, 31); // Aug 31 of Y+1
             const currentDate = new Date();
             if (currentDate > endOfYear1) {
               console.log(`[UoK Audit] Year 1 (${loopYearStr}) is COMPLETED. Running Global UoK Check...`);
               
               // Broaden Audit: Fetch all active students in this batch first
               const allStudents = await DegreeProgressAudit.findAll({
                 where: {
                   class_year: batch,
                   enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] }
                 },
                 attributes: ['student_id', 'student_name'],
                 group: ['student_id', 'student_name'],
                 raw: true
               });

               // Fetch all UoK records for this batch (including later terms/prerequisites)
               const audits = await DegreeProgressAudit.findAll({
                 where: {
                   class_year: batch,
                   enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] } 
                 },
                 attributes: ['student_id', 'student_name', 'pe_group_name', 'course_code', 'grade_result'],
                 raw: true
               });

               const studentMap = {};
                // Initialize all students with empty sets for counts
                allStudents.forEach(s => {
                  studentMap[s.student_id] = {
                    student_name: s.student_name,
                    uokPassed: {}, // Unique codes that are 'Pass' or null (Enrolled)
                    uokAttempted: {} // All attempted codes for tracking failures
                  };
                  UOKS.forEach(u => {
                    studentMap[s.student_id].uokPassed[u.name] = new Set();
                    studentMap[s.student_id].uokAttempted[u.name] = new Set();
                  });
                });

                // Populate counts with unique course codes that are Passed or Enrolled (NULL)
                for (const record of audits) {
                  if (!record.pe_group_name || !studentMap[record.student_id]) continue;
                  
                  const uokName = record.pe_group_name.trim();
                  const student = studentMap[record.student_id];
                  if (student.uokPassed[uokName]) {
                    student.uokAttempted[uokName].add(record.course_code);
                    const grade = record.grade_result;
                    if (grade === 'Pass' || grade === null) {
                      student.uokPassed[uokName].add(record.course_code);
                    }
                  }
                }

                let insertedCount = 0;
                for (const [studentId, data] of Object.entries(studentMap)) {
                  for (const uok of UOKS) {
                    const passedSet = data.uokPassed[uok.name];
                    const count = passedSet.size;
                    if (count < 2) {
                      // Identify failed courses: attempted but not in Passed set
                      const attemptedSet = data.uokAttempted[uok.name];
                      const failed = [...attemptedSet].filter(code => !passedSet.has(code));
                      
                      let shortfallDetail = 'NOT COMPLETED';
                      if (failed.length > 0) {
                        shortfallDetail = `Failed: ${failed.join(', ')}`;
                      }

                      await uok.model.upsert({
                        student_id: studentId,
                        student_name: data.student_name,
                        batch,
                        academic_year: normalizedYear, 
                        count_met: count,
                        shortfall_detail: shortfallDetail,
                        audit_date: new Date()
                      });
                      insertedCount++;
                      results.push({ studentId, studentName: data.student_name, uok: uok.name, count, shortfallDetail });
                    }
                  }
                }
               totalFlagged += insertedCount;
               console.log(`[UoK Audit] Global Check Done. Flagged: ${insertedCount} issues.`);

             } else {
               console.log(`[UoK Audit] Year 1 (${loopYearStr}) not fully completed yet. Skipping UoK check.`);
             }
          }
        }
      }

      console.log(`[UoK Audit] Finished. Total Flagged Records: ${totalFlagged}.`);
      if (totalFlagged === 0) console.log(`[UoK Audit] Result: 0 shortfalls found.`);

      // Re-fetch counts
      const uokCountsRes = await Promise.all(UOKS.map(async (uok) => {
        const count = await uok.model.count({ where: { batch, academic_year: normalizedYear } });
        return { uok: uok.name, flaggedCount: count };
      }));

      res.json({ message: 'Audit completed', uokCounts: uokCountsRes, details: results });
    } catch (error) {
      console.error('[UoK Audit] CRTICIAL ERROR:', error);
      res.status(500).json({ message: 'Error triggering audit', error: error.message });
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

      // Sort by student name
      allShortfalls.sort((a, b) => a.student_name.localeCompare(b.student_name));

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