// server/service/sportsAuditingCron.js
// Optional cron for full global audits on completed years (runs daily, checks for new completed years)

const cron = require('node-cron');
const { Op } = require('sequelize');
const sequelize = require('../config/connection');
const DegreeProgressAudit = require('../models/DegreeProgressAudit');
const BatchAcademicYears = require('../models/BatchAcademicYears');
const SportsShortfall = require('../models/SportsShortfall');
const logger = require('../utils/logger');


async function performGlobalSportsAudit() {
  try {
    logger.info('Performing global sports auditing for completed years...');


    const currentDate = new Date('2025-12-22');  // Fixed for context
    const currentMonth = currentDate.getMonth() + 1;
    const currentYear = currentDate.getFullYear();
    let currentAcadStartYear = currentYear;
    if (currentMonth < 8) {
      currentAcadStartYear = currentYear - 1;
    }
    const currentAcadYear = `${currentAcadStartYear}-${currentAcadStartYear + 1}`;

    // Get batches with completed year 1
    const batches = await BatchAcademicYears.findAll({
      where: {
        valid_academic_years: {
          [Op.contains]: [JSON.stringify([{ year: '2024-25' }])]  // Simplified; adjust to check if first year < current
        }
      },
      raw: true,
    });

    for (const batch of batches) {
      const firstYear = batch.valid_academic_years[0];  // Assume year 1 is first
      if (firstYear >= currentAcadYear) continue;  // Not completed

      // Query for year 1 terms (my_term 1-4)
      const audits = await DegreeProgressAudit.findAll({
        where: {
          class_year: batch.batch,
          pe_group_name: { [Op.iLike]: '%Sports Courses%' },
          [Op.or]: [
            { enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] } },
            { enrollment_status: null }
          ],
        },
        attributes: ['student_id', 'student_name', 'pe_group_name', 'grade_result', 'my_term', 'course_code'],
        raw: true,
      });

      // Group by student
      const studentMap = {};
      for (const audit of audits) {
        if (!studentMap[audit.student_id]) {
          studentMap[audit.student_id] = {
            student_name: audit.student_name,
            passedTerms: new Set(),
          };
        }
        
        const grade = audit.grade_result;
        // Count if Pass OR In-Progress (null)
        if (grade === 'Pass' || grade === null) {
          studentMap[audit.student_id].passedTerms.add(audit.course_code);
        }
      }

      // Flag if <4
      for (const [studentId, data] of Object.entries(studentMap)) {
        const numPassed = data.passedTerms.size;
        const period = 'Year-1';
        const details = numPassed < 4 ? `Only ${numPassed} sports passes completed in Year-1` : null;

        if (details) {
          await SportsShortfall.upsert({
            student_id: studentId,
            student_name: data.student_name,
            batch: batch.batch,
            academic_year: firstYear,
            period,
            shortfall_details: details,
            count_passed: numPassed,
          });
        } else {
          await SportsShortfall.destroy({
            where: { student_id: studentId, batch: batch.batch, academic_year: firstYear, period },
          });
        }
      }
    }
 
    logger.info('Global sports auditing complete.');
  } catch (error) {
    logger.error(error, 'Error in global sports auditing');
  }
}


function startCronJob() {
  logger.info('Cron job started: Global sports auditing daily at 3 AM.');

  cron.schedule('0 3 * * *', performGlobalSportsAudit);
  performGlobalSportsAudit();  // Run immediately
}

module.exports = { startCronJob, performGlobalSportsAudit };