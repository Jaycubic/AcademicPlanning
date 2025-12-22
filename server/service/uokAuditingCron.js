// server/service/uokAuditingCron.js
// Background cron for full UoK auditing (runs periodically, e.g., daily)
// For real-time, controller will trigger similar logic on demand for specific filters

const cron = require('node-cron');
const { Op, fn, col } = require('sequelize');
const sequelize = require('../config/connection');
const DegreeProgressAudit = require('../models/DegreeProgressAudit');
const BatchAcademicYears = require('../models/BatchAcademicYears');
// Import UoK models (assume all imported)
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

    // Get batches to audit (if specific, else all non-year1)
    let whereClause = { enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] } };  // Active students only
    if (batch) whereClause.class_year = batch;

    const audits = await DegreeProgressAudit.findAll({
      where: whereClause,
      attributes: [
        'student_id',
        'student_name',
        'class_year',
        'pe_group_name',
        'term_name',  // For term filtering if needed
      ],
      group: ['student_id', 'student_name', 'class_year', 'pe_group_name', 'term_name'],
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
          termsCompleted: new Set(),  // Track unique terms for year determination
        };
      }
      if (audit.pe_group_name && UOKS.some(u => u.name === audit.pe_group_name)) {
        studentGroups[key].uokCounts[audit.pe_group_name] = (studentGroups[key].uokCounts[audit.pe_group_name] || 0) + 1;
      }
      if (audit.term_name) studentGroups[key].termsCompleted.add(audit.term_name);
    }

    // For each student group, determine if year >1 and audit
    for (const [key, studentData] of Object.entries(studentGroups)) {
      const { batch } = studentData;
      const batchInfo = await BatchAcademicYears.findOne({ where: { batch } });
      if (!batchInfo) continue;

      const validYears = batchInfo.valid_academic_years;
      const isYear1Only = validYears.length === 1;  // If only first year, skip auditing
      if (isYear1Only) continue;

      // Determine max year for this student (up to provided academicYear or current)
      const maxYear = academicYear || validYears[validYears.length - 1];
      const yearIndex = validYears.indexOf(maxYear);
      if (yearIndex < 1) continue;  // Year 0 or 1, skip

      // Only audit if year >=2
      for (const uok of UOKS) {
        const count = studentData.uokCounts[uok.name] || 0;
        if (count < 2) {
          // Insert or update in UoK table
          await uok.model.upsert({
            student_id: studentData.student_id,
            student_name: studentData.student_name,
            batch,
            academic_year: maxYear,
            count_met: count,
          });
          console.log(`Flagged ${studentData.student_id} for ${uok.name}: count ${count}`);
        } else {
          // Remove if previously flagged (met requirement)
          await uok.model.destroy({
            where: {
              student_id: studentData.student_id,
              batch,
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
  performUokAuditing();  // Run immediately
}

module.exports = { startCronJob, performUokAuditing };  // Export for controller trigger