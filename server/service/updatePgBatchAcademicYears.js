// server/service/updatePgBatchAcademicYears.js
const cron = require('node-cron');
const { Op } = require('sequelize');
const sequelize = require('../config/connection');
const PgAcademicYears = require('../models/PgAcademicYears');
const PgDegreeProgressAudit = require('../models/PgDegreeProgressAudit'); 
require('dotenv').config();
const logger = require('../utils/logger');

async function updatePgBatchAcademicYears() {
  try {
    logger.info('Updating PG batch academic years...');

    // Get unique batches from pg_degree_progress_audit
    const uniqueBatches = await PgDegreeProgressAudit.findAll({
      attributes: [[sequelize.fn('DISTINCT', sequelize.col('class_year')), 'class_year']],
      where: { class_year: { [Op.not]: null } },
      raw: true,
    });

    const currentDate = new Date();
    const currentMonth = currentDate.getMonth() + 1;
    const currentYear = currentDate.getFullYear();

    // Determine current academic year start: July 1
    let currentAcadStartYear = currentYear;
    if (currentMonth < 7) {
      currentAcadStartYear = currentYear - 1;
    }
    const currentAcadYearStr = `${currentAcadStartYear}-${currentAcadStartYear + 1}`;

    for (const { class_year: batch } of uniqueBatches) {
      if (!batch || batch.length < 4) continue;

      // Extract year using regex (looks for 20XX)
      const match = batch.match(/(20\d{2})/);
      if (!match) {
        logger.warn({ batch }, 'Skipping invalid PG batch format');
        continue;
      }

      const batchYear = parseInt(match[1], 10);
      const firstAcadYear = `${batchYear}-${batchYear + 1}`;

      // Determine program duration
      let maxYears = 2;
      if (batch.startsWith('PGPEI')) {
        maxYears = 1;
      }

      // Generate valid years: from first up to maxYears or current (whichever is less)
      let validYears = [firstAcadYear];
      let yearsGenerated = 1;
      let nextYear = batchYear + 1;
      
      while (yearsGenerated < maxYears) {
        const nextAcadYear = `${nextYear}-${nextYear + 1}`;
        if (nextAcadYear > currentAcadYearStr) break;
        validYears.push(nextAcadYear);
        nextYear++;
        yearsGenerated++;
      }

      // Upsert into table
      await PgAcademicYears.upsert({
        batch,
        valid_academic_years: validYears,
      });

      logger.info({ batch, validYears }, 'Updated PG batch academic years');
    }

    logger.info('PG batch academic years update complete.');
  } catch (error) {
    logger.error(error, 'Error updating PG batch academic years');
  }
}

function startCronJob() {
  logger.info('Cron job started: Updating PG batch academic years daily at midnight.');
  cron.schedule('0 0 * * *', updatePgBatchAcademicYears);
  updatePgBatchAcademicYears();  // Run immediately
}

module.exports = {
  startCronJob,
  updatePgBatchAcademicYears
};
