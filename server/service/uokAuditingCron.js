// server/service/uokAuditingCron.js
// Background cron for full UoK auditing (runs periodically, e.g., daily)
// For real-time, controller will trigger similar logic on demand for specific filters

const cron = require('node-cron');
const { Op } = require('sequelize');
const sequelize = require('../config/connection');
const DegreeProgressAudit = require('../models/DegreeProgressAudit');
const BatchAcademicYears = require('../models/BatchAcademicYears');
const UokFinePerformingArts = require('../models/UokFinePerformingArts');
const UokHumanities = require('../models/UokHumanities');
const UokPhysicalNaturalSciences = require('../models/UokPhysicalNaturalSciences');
const UokGlobalStudies = require('../models/UokGlobalStudies');
const UokSocialSciences = require('../models/UokSocialSciences');
require('dotenv').config();

const UOKS = [
  { name: 'UoK - Fine & Performing Arts', model: UokFinePerformingArts },
  { name: 'UoK - Humanities', model: UokHumanities },
  { name: 'UoK - Physical & Natural Sciences', model: UokPhysicalNaturalSciences },
  { name: 'UoK - Global Studies', model: UokGlobalStudies },
  { name: 'UoK - Social Sciences', model: UokSocialSciences },
];

async function performUokAuditing(batch = null, academicYear = null) {
  try {
    console.log(`Performing UoK auditing for batch: ${batch || 'ALL'}, academicYear: ${academicYear || 'UP TO CURRENT'}`);

    // Truncate if specific filter values provided (on-demand audit)
    if (batch && academicYear) {
      const destroyPromises = UOKS.map(uok => 
        uok.model.destroy({ 
          where: { 
            batch, 
            academic_year: academicYear 
          } 
        }).catch(err => {
          console.error(`Error truncating ${uok.name}:`, err);
          // Continue even if one fails
        })
      );
      await Promise.all(destroyPromises);
      console.log(`Truncated records for batch: ${batch}, academic_year: ${academicYear}`);
    }

    // Get batches to audit (if specific, else all non-year1)
    let whereClause = { 
      enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] },
      // Important: For global audit we typically look at Year 1 specific terms (1-4) primarily?
      // Or just look at all valid records?
      // "Piece 1" says: "Requirement: Each student must complete ... by the end of Year 1."
      // So filtering for Terms 1-4 is safer to exclude potentially extra courses later (optional)
      my_term: { [Op.between]: [1, 4] } 
    };
    if (batch) whereClause.class_year = batch;

    const audits = await DegreeProgressAudit.findAll({
      where: whereClause,
      attributes: [
        'student_id',
        'student_name',
        'class_year',
        'pe_group_name',
        'grade_result'
      ],
      // No grouping in SQL, handle in JS to count PASSES
      raw: true,
    });

    // Group by student and batch
    const studentGroups = {};
    for (const audit of audits) {
      const key = `${audit.student_id}-${audit.class_year}`;
      if (!studentGroups[key]) {
        studentGroups[key] = {
          student_id: audit.student_id,
          student_name: audit.student_name,
          batch: audit.class_year,
          uokCounts: {},
        };
        UOKS.forEach(u => studentGroups[key].uokCounts[u.name] = 0);
      }
      
      const uokName = audit.pe_group_name;
      const isUok = UOKS.some(u => u.name === uokName);
      
      // Enforce PASS grade
      if (isUok && audit.grade_result === 'Pass') {
        studentGroups[key].uokCounts[uokName] = (studentGroups[key].uokCounts[uokName] || 0) + 1;
      }
    }

    // Get batchInfo once if batch specified
    let batchInfo = null;
    if (batch) {
      batchInfo = await BatchAcademicYears.findOne({ where: { batch } });
      if (!batchInfo) return; // No batch, skip
    }

    // For each student group, determine if year >1 and audit
    for (const [key, studentData] of Object.entries(studentGroups)) {
      const { batch: studentBatch } = studentData;
      
      // If batch specified, use it; else get per student
      const currentBatchInfo = batch ? batchInfo : await BatchAcademicYears.findOne({ where: { batch: studentBatch } });
      if (!currentBatchInfo) continue;

      const validYears = currentBatchInfo.valid_academic_years;
      const isYear1Only = validYears.length === 1;  // If only first year, skip auditing (Cron usually for completed years)
      
      // If we are passing specific academicYear, use it; else logic
      // Piece 1 logic: "Special Case: Batch Still in Year 1 ... No UoK auditing must occur"
      // So Cron only runs if Year 1 is done?
      if (isYear1Only && !academicYear) continue; 
      
      const maxYear = academicYear || validYears[validYears.length - 1];
      
      // If manually triggered for Year 1 (which shouldn't happen for Global Audit per logic, but as safeguard)
      // We'll proceed.

      for (const uok of UOKS) {
        const count = studentData.uokCounts[uok.name] || 0;
        if (count < 2) {
          // Insert or update in UoK table
          await uok.model.upsert({
            student_id: studentData.student_id,
            student_name: studentData.student_name,
            batch: studentBatch,
            academic_year: maxYear,
            count_met: count,
            audit_date: new Date()
          });
          console.log(`Flagged ${studentData.student_id} for ${uok.name}: count ${count}`);
        } else {
          // Remove if previously flagged (met requirement)
          await uok.model.destroy({
            where: {
              student_id: studentData.student_id,
              batch: studentBatch,
              academic_year: maxYear,
            },
          });
        }
      }
    }

    console.log('UoK auditing complete.');
  } catch (error) {
    console.error('Error in UoK auditing:', error);
  }
}

function startCronJob() {
  console.log('Cron job started: Full UoK auditing daily at 2 AM.');
  cron.schedule('0 2 * * *', () => performUokAuditing());  // Full audit
  // performUokAuditing();  // Run immediately - commented out to prevent double run on startup if desired/called by other means
}

module.exports = { startCronJob, performUokAuditing };