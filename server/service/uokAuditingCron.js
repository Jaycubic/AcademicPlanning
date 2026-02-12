// server/service/uokAuditingCron.js
// Background cron for full UoK auditing (runs periodically, e.g., daily)

const cron = require('node-cron');
const { Op, fn, col } = require('sequelize');
const sequelize = require('../config/connection');
const DegreeProgressAudit = require('../models/DegreeProgressAudit');
const BatchAcademicYears = require('../models/BatchAcademicYears');
const UokFinePerformingArts = require('../models/UokFinePerformingArts');
const UokHumanities = require('../models/UokHumanities');
const UokPhysicalNaturalSciences = require('../models/UokPhysicalNaturalSciences');
const UokGlobalStudies = require('../models/UokGlobalStudies');
const UokSocialSciences = require('../models/UokSocialSciences');
require('dotenv').config();
const logger = require('../utils/logger');


const UOKS = [
  { name: 'UoK - Fine & Performing Arts', model: UokFinePerformingArts },
  { name: 'UoK - Humanities', model: UokHumanities },
  { name: 'UoK - Physical & Natural Sciences', model: UokPhysicalNaturalSciences },
  { name: 'UoK - Global Studies', model: UokGlobalStudies },
  { name: 'UoK - Social Sciences', model: UokSocialSciences },
];

async function performUokAuditing(batch = null, academicYear = null) {
  try {
    logger.info({ batch: batch || 'ALL', academicYear: academicYear || 'UP TO CURRENT' }, 'Performing UoK auditing');


    // If a specific batch is provided, we only audit that batch
    const batchesToAudit = batch ? [batch] : await DegreeProgressAudit.findAll({
      attributes: [[fn('DISTINCT', col('class_year')), 'class_year']],
      raw: true
    }).then(rows => rows.map(r => r.class_year));

    for (const currentBatch of batchesToAudit) {
      if (!currentBatch) continue;

      const batchInfo = await BatchAcademicYears.findOne({ where: { batch: currentBatch } });
      if (!batchInfo) continue;

      const validYears = batchInfo.valid_academic_years;
      if (validYears.length === 0) continue;

      // Determine max academic year to write under
      const targetYear = academicYear || validYears[validYears.length - 1];

      // Broaden Audit: Fetch all active students in this batch
      const allStudents = await DegreeProgressAudit.findAll({
        where: {
          class_year: currentBatch,
          [Op.or]: [
            { enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] } },
            { enrollment_status: null }
          ]
        },
        attributes: ['student_id', 'student_name'],
        group: ['student_id', 'student_name'],
        raw: true
      });

      // Fetch all UoK records for this batch
      const audits = await DegreeProgressAudit.findAll({
        where: {
          class_year: currentBatch,
          [Op.or]: [
            { enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] } },
            { enrollment_status: null }
          ]
        },
        attributes: ['student_id', 'student_name', 'pe_group_name', 'course_code', 'grade_result'],
        raw: true
      });

      const studentMap = {};
      allStudents.forEach(s => {
        studentMap[s.student_id] = {
          student_name: s.student_name,
          uokCounts: {}
        };
        UOKS.forEach(u => studentMap[s.student_id].uokCounts[u.name] = new Set());
      });

      for (const record of audits) {
        if (!record.pe_group_name || !studentMap[record.student_id]) continue;
        const uokName = record.pe_group_name.trim();
        const isUok = UOKS.some(u => u.name === uokName);
        if (isUok) {
          const grade = record.grade_result;
          if (grade === 'Pass' || grade === null) {
            studentMap[record.student_id].uokCounts[uokName].add(record.course_code);
          }
        }
      }

      for (const [studentId, data] of Object.entries(studentMap)) {
        for (const uok of UOKS) {
          const count = data.uokCounts[uok.name].size;
          if (count < 2) {
            await uok.model.upsert({
              student_id: studentId,
              student_name: data.student_name,
              batch: currentBatch,
              academic_year: targetYear,
              count_met: count,
              audit_date: new Date()
            });
          } else {
            // Satisfaction met: Destroy any existing shortfall record
            await uok.model.destroy({
              where: {
                student_id: studentId,
                batch: currentBatch,
                academic_year: targetYear
              }
            });
          }
        }
      }
    }
 
    logger.info('UoK auditing complete.');
  } catch (error) {
    logger.error(error, 'Error in UoK auditing');
  }
}


function startCronJob() {
  logger.info('Cron job started: Full UoK auditing daily at 2 AM.');

  cron.schedule('0 2 * * *', () => performUokAuditing());
}

module.exports = { startCronJob, performUokAuditing };