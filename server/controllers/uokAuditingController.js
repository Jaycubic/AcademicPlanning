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

      // 3. Inclusive Loop: Audit from Batch Start Year UP TO Selected Year
      // UoK check is ONLY applicable at the end of Year 1.
      // So we iterate years, and if we encounter "Year 1" (which is batchStartYear) AND it is completed, we run the check.
      
      for (let y = batchStartYear; y <= selectedYearStart; y++) {
        const loopYearStr = `${y}-${y + 1}`;
        console.log(`[UoK Audit] Checking range: ${loopYearStr}...`);

        // Check if this year is Year 1
        // Year 1 is defined as [batchStartYear] to [batchStartYear+1]
        // UoK requires completion of Year 1 (Terms 1,2,3,4)
        const isYear1Str = `${batchStartYear}-${batchStartYear + 1}`;
        
        // Logic: specific UoK check applies to Year 1.
        if (loopYearStr === isYear1Str) {
           const endOfYear1 = new Date(y + 1, 7, 31); // Aug 31 of Y+1
           const currentDate = new Date();
           if (currentDate > endOfYear1) {
             console.log(`[UoK Audit] Year 1 (${loopYearStr}) is COMPLETED. Running Global UoK Check...`);
             
             // Run Check
             const audits = await DegreeProgressAudit.findAll({
              where: {
                class_year: batch,
                my_term: { [Op.in]: ['1', '2', '3', '4'] }, 
                enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] } 
              },
              attributes: ['student_id', 'student_name', 'pe_group_name', 'grade_result'],
              raw: true
            });

            if (audits.length === 0) {
              console.log(`[UoK Audit] No academic records found for ${loopYearStr}.`);
              continue;
            }

            const studentMap = {};
            for (const record of audits) {
              if (!record.pe_group_name) continue;
              if (!studentMap[record.student_id]) {
                studentMap[record.student_id] = {
                  student_name: record.student_name,
                  uokCounts: {}
                };
                UOKS.forEach(u => studentMap[record.student_id].uokCounts[u.name] = 0);
              }
              const uokName = record.pe_group_name;
              const isUok = UOKS.some(u => u.name === uokName);
              if (isUok && record.grade_result === 'Pass') {
                studentMap[record.student_id].uokCounts[uokName] = (studentMap[record.student_id].uokCounts[uokName] || 0) + 1;
              }
            }

            let insertedCount = 0;
            for (const [studentId, data] of Object.entries(studentMap)) {
              for (const uok of UOKS) {
                const count = data.uokCounts[uok.name] || 0;
                if (count < 2) {
                  // Write shortfall to the normalizedYear (so it shows up in current view), OR keep it at loopYearStr?
                  // User said "Inclusive... send their result to client... before the year... and up to".
                  // Usually user filters by "2024-25". If shortfall happened in "2023-24", should it show?
                  // Yes, "Inclusive" means "Show me all active shortfalls up to this point".
                  // So we write it with academic_year = normalizedYear (the viewed year) effectively snapshots "Current Status".
                  // OR we write as occurred year, and Frontend filters? 
                  // User: "DISPLAY THOSE... SINCE ONLY UOK HAS VALUES".
                  // Safe bet: Write it with the *Selected Academic Year* so the basic GET query finds it.
                  
                  await uok.model.upsert({
                    student_id: studentId,
                    student_name: data.student_name,
                    batch,
                    academic_year: normalizedYear, // Key strategy: Persist as "Current Active Shortfall" for the requested view
                    count_met: count,
                    audit_date: new Date()
                  });
                  insertedCount++;
                  results.push({ student: data.student_name, uok: uok.name, risk: 'Low Count', count });
                }
              }
            }
            totalFlagged += insertedCount;
            console.log(`[UoK Audit] Year 1 Check Done. Flagged: ${insertedCount} issues.`);

           } else {
             console.log(`[UoK Audit] Year 1 (${loopYearStr}) not fully completed yet. Skipping UoK check.`);
           }
        }
      }

      console.log(`[UoK Audit] Finished. Total Flagged Records: ${totalFlagged}.`);
      if (totalFlagged === 0) console.log(`[UoK Audit] Result: 0 shortfalls found.`);

      // Re-fetch counts
      const uokCounts = await Promise.all(UOKS.map(async (uok) => {
        const count = await uok.model.count({ where: { batch, academic_year: normalizedYear } });
        return { uok: uok.name, flaggedCount: count };
      }));

      res.json({ message: 'Audit completed', uokCounts, details: results });
    } catch (error) {
      console.error('[UoK Audit] CRTICIAL ERROR:', error);
      res.status(500).json({ message: 'Error triggering audit', error: error.message });
    }
  },

  async getAuditData(req, res) {
    try {
      const { batch, academicYear, page = 1, limit = 100, search = '' } = req.query;
      if (!batch || !academicYear) return res.status(400).json({ message: 'Batch and Academic Year required' });

      // Normalize academicYear to ensure hyphen (in case en-dash from frontend)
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
          attributes: ['student_id', 'student_name', 'batch', 'academic_year', 'count_met'],
          raw: true
        });
        return rows.map(r => ({ ...r, uok_name: uok.name }));
      }));

      // Flatten
      let allShortfalls = results.flat();

      // Sort by student name
      allShortfalls.sort((a, b) => a.student_name.localeCompare(b.student_name));

      // Calculate Stats - totalShortfalls as sum of flagged records per category (total shortfalls, allowing multiples per student)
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