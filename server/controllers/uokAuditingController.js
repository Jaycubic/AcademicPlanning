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

  async isYearCompleted(academicYear) {
    // Current system logic: August rollover
    const currentDate = new Date(); // Use current system date
    const currentMonth = currentDate.getMonth() + 1;
    const currentYear = currentDate.getFullYear();
    let currentAcadStartYear = currentYear;
    if (currentMonth < 8) {
      currentAcadStartYear = currentYear - 1;
    }
    const currentAcadYearStr = `${currentAcadStartYear}-${currentAcadStartYear + 1}`;
    
    // Simple string comparison for 'YYYY-YY' works
    return academicYear < currentAcadYearStr;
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
    try {
      const { batch, academicYear, period } = req.body;
      if (!batch || !academicYear) return res.status(400).json({ message: 'Batch and Academic Year required' });

      const batchInfo = await BatchAcademicYears.findOne({ where: { batch } });
      if (!batchInfo) return res.status(404).json({ message: 'Batch not found' });

      const validYears = batchInfo.valid_academic_years;
      const yearIndex = validYears.indexOf(academicYear);
      
      const isCompleted = await uokAuditingController.isYearCompleted(academicYear);
      
      // SAFE TRUNCATE: Clear records for this batch/year (and potentially period)
      // UoK shortfalls are keyed by batch/year in the models. 
      // If we are doing 'Term-Level' audit, we might not want to clear GLOBAL records?
      // But user requirement says: "IF THE USER CHANGES ANY VALUES... DATA SHOULD BE WRITTEN... TABLE SHOULD BE TRUNCATED"
      // Since UoK tables don't have 'period' column in the unique key (check models... models have batch, academic_year),
      // clearing them means we clear the year's status.
      // If we run Term 1 audit, we clear Year status.
      // If we run Global audit, we clear Year status.
      // This matches the "Truncate" requirement.
      for (const uok of UOKS) {
         await uok.model.destroy({
             where: { batch, academic_year: academicYear }
         });
      }

      let results = [];

      if (isCompleted) {
        // --- GLOBAL AUDIT (Year Completed) ---
        // Logic: Check all Year records. Must have >= 2 PASSES per UoK logic.
        // Ignores 'period' input.
        
        console.log(`Global UoK Audit for Batch: ${batch}, Year: ${academicYear}`);

        // Fetch all relevant records for the batch/year
        // Assuming Year 1 = terms 1-4, Year 2 = terms 5-6 etc.
        // For simplicity, if yearIndex=0 (Year 1), we look at terms 1-4.
        // If later years, we might look at cumulative?
        // Piece 1 requirement focused on Year 1 UoK completion.
        // We will assume "UoK requirements" are primarily Year 1 completion per description.
        // If user selects later year, inclusive logic applies, but core check is "Did they finish UoKs in Year 1?"
        // We scan all terms up to end of selected year? 
        // Piece 1 says: "Each student must complete at least 2 courses in each UoK category by the end of Year 1."
        // So we strictly look at Year 1 data (Terms 1-4).

        const audits = await DegreeProgressAudit.findAll({
          where: {
            class_year: batch,
            // my_term range for Year 1 is 1-4.
            my_term: { [Op.in]: ['1', '2', '3', '4'] }, 
            enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] } 
          },
          attributes: ['student_id', 'student_name', 'pe_group_name', 'grade_result'],
          raw: true
        });

        const studentMap = {};
        
        // Group and Count PASSES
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

        // Evaluate Requirements
        for (const [studentId, data] of Object.entries(studentMap)) {
          for (const uok of UOKS) {
            const count = data.uokCounts[uok.name] || 0;
            if (count < 2) {
              // Flag Student
              await uok.model.upsert({
                student_id: studentId,
                student_name: data.student_name,
                batch,
                academic_year: academicYear,
                count_met: count, // This is count of PASSED courses
                audit_date: new Date()
              });
              
              // Emit socket event
              try {
                const { getIo } = require('../socket');
                const io = getIo();
                io.emit('auditUpdate', { type: 'UOK', batch, academicYear, period: 'Year-1' });
              } catch (e) { console.error('Socket emit failed', e); }

              results.push({ student: data.student_name, uok: uok.name, risk: 'Low Count', count });
            } else {
              // Clear flag if exists
              await uok.model.destroy({
                where: { student_id: studentId, batch, academic_year: academicYear }
              });
            }
          }
        }

      } else {
        // --- TERM-LEVEL AUDIT (Year In-Progress) ---
        // Logic: specific period. Check for Failures only. DO NOT check >= 2 count.
        // Cases:
        // 1. No record for term -> Not Reached -> No Flag.
        // 2. Record exists, Grade = Pass -> No Flag.
        // 3. Record exists, Grade = null/empty -> Ongoing -> No Flag.
        // 4. Record exists, Grade != Pass -> Fail -> FLAG.

        if (!period) return res.status(400).json({ message: 'Period required for ongoing year audit' });
        
        console.log(`Term-Level UoK Audit for Batch: ${batch}, Year: ${academicYear}, Period: ${period}`);

        const targetTerms = (await uokAuditingController.getMyTermForPeriod(yearIndex, period)).map(String);

        // We need list of all Active students to ensure we handle "Not Reached" implicitly (by not finding bad records)
        // Actually, we only care about flagging Failures.
        // So we query records that match the term + UoK + Bad Grade.

        const audits = await DegreeProgressAudit.findAll({
          where: {
            class_year: batch,
            my_term: { [Op.in]: targetTerms },
            enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] }
          },
          attributes: ['student_id', 'student_name', 'pe_group_name', 'grade_result'],
          raw: true
        });

        // Group per student to handle potential multiple records (though rare for same UoK in same term?)
        // Actually simple iteration is enough. If any record is a FAIL, we flag.
        
        for (const record of audits) {
          if (!record.pe_group_name) continue;
          
          // Identify if it's one of the monitored UoKs
          const uokObj = UOKS.find(u => u.name === record.pe_group_name);
          if (!uokObj) continue;

          // Check Grade Logic
          const grade = record.grade_result;
          const isPass = grade === 'Pass';
          const isOngoing = !grade || grade.trim() === '';

          if (!isPass && !isOngoing) {
             // It is a failure
             // Flag the student
             // Note: The UoK models defined in Piece 1 (e.g. UokHumanities) store 'count_met'.
             // For a term-level failure, 'count_met' might be ambiguous. 
             // We can store 0 or -1 to indicate failure? Or just use same table.
             // The prompt says: "if fail meaning flagged in shortfall" - 
             // Requirement says: "auditing ... will not Follow that >= 2 ... if fail meaning flagged".
             // We will use the existing table structure. count_met can be 0 or current accumulated passes.
             // We'll set it to 0 to signify "Requirement Not Met / Issue detected".
             
             await uokObj.model.upsert({
               student_id: record.student_id,
               student_name: record.student_name,
               batch,
               academic_year: academicYear,
               count_met: 0, // Using 0 to represent flagged state (failure)
               audit_date: new Date()
             });
             
             // Emit socket event
             try {
               const { getIo } = require('../socket');
               const io = getIo();
               io.emit('auditUpdate', { type: 'UOK', batch, academicYear, period });
             } catch (e) { console.error('Socket emit failed', e); }

             results.push({ student: record.student_name, uok: uokObj.name, risk: 'Failed Course', grade });
          } else {
             // If they are ongoing or passed, we do NOT flag.
             // But we should also potentially CLEANUP previous flags if they fixed it?
             // Since this is real-time, if they re-audit and now it's passed, we should remove flag.
             // But we need to be careful not to remove flags from OTHER terms if we are only checking THIS term.
             // Current table key is student+batch+acadYear. It doesn't have 'period' (term) like Sports table.
             // This implies the UoK table is "Yearly Status". 
             // If we flag for Term 1 failure, and then in Term 2 they pass... 
             // We might overwrite? 
             // For now, based on requirements, we ensure if this specific check finds no issue, we assume safe?
             // NO. Only remove flag if we are sure?
             // Simpler approach: If we find a failure, we UPSERT. 
             // If we find a PASS for this record, we only unflag if that was the ONLY issue?
             // Given the constraint of the table (no term column), term-level auditing on a yearly table is tricky.
             // However, for "In Progress" year, usually we show dynamic status.
             // If user fixes the grade, re-running this audit should clear it.
             // We will attempt to remove flag if they PASS this specific interaction, 
             // BUT this might clear flags from other terms? 
             // For UoK, usually 1 course per term. 
             // Safe assumption: If we audit Term X and find PASS, remove flag for this Year?
             // Or better: We only Upsert on Failure. User manually fixes?
             // Let's stick to: If Failure -> Upsert.
             // If 'Pass' -> Destroy? (This assumes they don't have a failure in another term of same year?)
             // Since UoK requirement is global (2 per year), strictly speaking term-failures are just warnings.
             // We will Destroy if we see a Pass or Ongoing to ensure "Clean State" for this specific check.
             
             if (isPass || isOngoing) {
                // To be safe, maybe don't destroy blind. 
                // But generally, if they are re-auditing, they expect status update.
                // We will only destroy if we found this specific record was OK.
                // To avoid clearing other failures, we might need to check if OTHER failures exist?
                // For simplicity and standard "Piece 1" logic which was global:
                // We will NOT destroy here to be safe, UNLESS we want to clear a specific student's flag.
                // Actually, if a student Retakes and Passes, they want the flag gone.
                // We will existing logic: if count < 2 global -> flag. 
                // Here: fail -> flag. 
                // We will leave destruction for the Global Audit or manual intervention for now 
                // unless we are sure. identifying "which term flag" without term column is hard.
                // WE WILL ADHERE TO: Flag on Failure. 
                // If user wants to clear, they run Global Audit later or we assume data fix.
                // (Optional: check if any failures exist for this student in this year? Logic gets complex).
                // Let's implement: If Failure -> Upsert.
             }
          }
        }
      }

      // Re-fetch counts for UI response
      const uokCounts = await Promise.all(UOKS.map(async (uok) => {
        const count = await uok.model.count({ where: { batch, academic_year: academicYear || { [Op.not]: null } } });
        return { uok: uok.name, flaggedCount: count };
      }));

      res.json({ message: 'Audit completed', uokCounts, details: results });
    } catch (error) {
      console.error('Error triggering UoK audit:', error);
      res.status(500).json({ message: 'Error triggering audit', error: error.message });
    }
  },

  async getAuditData(req, res) {
    try {
      const { batch, academicYear, page = 1, limit = 100, search = '' } = req.query;
      if (!batch || !academicYear) return res.status(400).json({ message: 'Batch and Academic Year required' });

      // Calculate offset
      const offset = (parseInt(page) - 1) * parseInt(limit);
      const limitVal = parseInt(limit);

      // Prepare common where clause
      const where = { batch, academic_year: academicYear };
      if (search) {
        where.student_name = { [Op.iLike]: `%${search}%` };
      }

      // Fetch from ALL 5 tables
      // For efficiency, we can run Promise.all
      // Note: Pagination across 5 tables is tricky.
      // Better approach: 
      // 1. Fetch ALL shortfalls matching filter (shouldn't be huge usually)
      // 2. Combine and sort
      // 3. Slice for pagination
      // If dataset is huge, this is bad, but for auditing shortfalls it's usually manageable (< 1000).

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

      // Calculate Stats
      const stats = {
        totalShortfalls: allShortfalls.length,
        byCategory: {}
      };
      
      UOKS.forEach(u => stats.byCategory[u.name] = 0);
      allShortfalls.forEach(s => {
        if (stats.byCategory[s.uok_name] !== undefined) {
          stats.byCategory[s.uok_name]++;
        }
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
