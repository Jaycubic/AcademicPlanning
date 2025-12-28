// server/service/updateBatchAcademicYears.js
// Cron job to update valid_academic_years for batches based on logic
// Runs daily, extracts last 2 digits from batch, computes years up to current (Aug changeover)

const cron = require('node-cron');
const { Op } = require('sequelize');
const sequelize = require('../config/connection');
const BatchAcademicYears = require('../models/BatchAcademicYears');
const DegreeProgressAudit = require('../models/DegreeProgressAudit');  // To get unique batches
require('dotenv').config();

async function updateBatchAcademicYears() {
  try {
    console.log('Updating batch academic years...');

    // Get unique batches from degreeprogressaudit
    const uniqueBatches = await DegreeProgressAudit.findAll({
      attributes: [[sequelize.fn('DISTINCT', sequelize.col('class_year')), 'class_year']],
      where: { class_year: { [Op.not]: null } },
      raw: true,
    });

    const currentDate = new Date();  // Current: Dec 22, 2025
    const currentMonth = currentDate.getMonth() + 1;  // 1-12
    const currentYear = currentDate.getFullYear();

    // Determine current academic year start: Aug 1
    let currentAcadStartYear = currentYear;
    if (currentMonth < 8) {
      currentAcadStartYear = currentYear - 1;
    }
    const currentAcadYear = `${currentAcadStartYear}-${currentAcadStartYear + 1}`;

    for (const { class_year: batch } of uniqueBatches) {
      if (!batch || batch.length < 4) continue;

      // Extract year using regex (looks for 20XX)
      const match = batch.match(/(20\d{2})/);
      if (!match) {
        console.warn(`Skipping invalid batch format: ${batch}`);
        continue;
      }
      const batchYear = parseInt(match[1], 10);
      const firstAcadYear = `${batchYear}-${batchYear + 1}`;

      // Generate valid years: from first up to current (inclusive if past Aug)
      let validYears = [firstAcadYear];
      let nextYear = batchYear + 1;
      while (true) {
        const nextAcadYear = `${nextYear}-${nextYear + 1}`;
        // Stop if nextAcadYear > currentAcadYear +1 (future)
        if (nextAcadYear > `${currentAcadStartYear + 1}-${currentAcadStartYear + 2}`) break;
        validYears.push(nextAcadYear);
        nextYear++;
      }

      // Upsert into table
      await BatchAcademicYears.upsert({
        batch,
        valid_academic_years: validYears,
      });

      console.log(`Updated batch ${batch}:`, validYears);
    }

    console.log('Batch academic years update complete.');
  } catch (error) {
    console.error('Error updating batch academic years:', error);
  }
}

function startCronJob() {
  console.log('Cron job started: Updating batch academic years daily at midnight.');
  cron.schedule('0 0 * * *', updateBatchAcademicYears);
  updateBatchAcademicYears();  // Run immediately
}

module.exports = startCronJob;