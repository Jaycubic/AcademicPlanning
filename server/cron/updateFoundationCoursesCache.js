// server/cron/updateFoundationCoursesCache.js
// Cron job to populate/update foundation courses cache from annexure table

const cron = require('node-cron');
const { Op } = require('sequelize');
const sequelize = require('../config/connection');
const Annexure = require('../models/Annexure');  // Assume Annexure model exists
const FoundationCoursesCache = require('../models/FoundationCoursesCache');
require('dotenv').config();

async function updateFoundationCoursesCache() {
  try {
    console.log('Updating foundation courses cache...');

    // Fetch all relevant records
    const annexureData = await Annexure.findAll({
      where: {
        category: 'Foundation Core',
      },
      attributes: ['batch', 'academic_year', 'year', 'course_code'],
      raw: true,
    });

    // Group by batch, academic_year, year_level and collect unique course_codes
    const cacheMap = {};
    for (const row of annexureData) {
      const yearLevel = parseInt(row.year, 10);
      if (isNaN(yearLevel) || yearLevel < 1 || yearLevel > 4) continue;  // Only years 1-2 for foundation
      const key = `${row.batch}-${row.academic_year}-${yearLevel}`;
      if (!cacheMap[key]) {
        cacheMap[key] = {
          batch: row.batch,
          academic_year: row.academic_year,
          year_level: yearLevel,
          courses: new Set(),
        };
      }
      cacheMap[key].courses.add(row.course_code);
    }

    // Upsert into cache
    for (const data of Object.values(cacheMap)) {
      await FoundationCoursesCache.upsert({
        batch: data.batch,
        academic_year: data.academic_year,
        year_level: data.year_level,
        mandatory_courses: Array.from(data.courses),
      });
    }

    // ── Safe cleanup: remove only batches whose start year is 5+ years in the
    // past. Avoids lexicographic text comparison bug (e.g. '2024-2025' < '2024-25'
    // evaluates TRUE, which was silently wiping UGLE2022 records after upsert).
    const currentStartYear = new Date().getFullYear();
    const staleThresholdYear = currentStartYear - 5;

    const batchesInCache = await FoundationCoursesCache.findAll({
      attributes: ['batch'],
      group: ['batch'],
      raw: true,
    });

    for (const { batch } of batchesInCache) {
      const yearMatch = batch.match(/(\d{4})/);
      if (yearMatch && parseInt(yearMatch[1], 10) < staleThresholdYear) {
        await FoundationCoursesCache.destroy({ where: { batch } });
        console.log(`[FoundationCoursesCache] Cleaned stale batch: ${batch}`);
      }
    }

    console.log('Foundation courses cache updated.');
  } catch (error) {
    console.error('Error updating cache:', error);
  }
}

function startCronJob() {
  console.log('Cron job started: Updating foundation courses cache daily at 1 AM.');
  cron.schedule('0 1 * * *', updateFoundationCoursesCache);
  updateFoundationCoursesCache();  // Run immediately
}

module.exports = { startCronJob, updateFoundationCoursesCache };