// server/cron/updateMandatoryCoursesCache.js
// Cron job to populate/update mandatory courses cache from annexure table
// Runs daily or on annexure changes (can be triggered via event)

const cron = require('node-cron');
const { Op } = require('sequelize');
const sequelize = require('../config/connection');
const Annexure = require('../models/Annexure');  // Assume Annexure model exists
const MandatoryCoursesCache = require('../models/MandatoryCoursesCache');
require('dotenv').config();

async function updateMandatoryCoursesCache() {
  try {
    console.log('Updating mandatory courses cache...');

    // Fetch all relevant records without DISTINCT/GROUP in SQL, aggregate in JS
    const annexureData = await Annexure.findAll({
      where: {
        category: { [Op.in]: ['Major', 'Minor'] },
        attribute: 'Core',
      },
      attributes: ['batch', 'academic_year', 'semester', 'area', 'category', 'course_code'],
      raw: true,
    });

    // Group by unique key and collect unique course_codes
    const cacheMap = {};
    for (const row of annexureData) {
      const normalizedSem = row.semester.replace(/^(Sem\s*-?\s*)?(\d+)$/, 'Sem $2').trim();
      const key = `${row.batch}-${row.academic_year}-${normalizedSem}-${row.area}-${row.category}`;
      if (!cacheMap[key]) {
        cacheMap[key] = {
          batch: row.batch,
          academic_year: row.academic_year,
          semester: normalizedSem,
          specialization: row.area,
          category: row.category,
          courses: new Set(),
        };
      }
      cacheMap[key].courses.add(row.course_code);
    }

    // Convert sets to arrays and upsert
    for (const data of Object.values(cacheMap)) {
      await MandatoryCoursesCache.upsert({
        batch: data.batch,
        academic_year: data.academic_year,
        semester: data.semester,
        specialization: data.specialization,
        category: data.category,
        mandatory_courses: Array.from(data.courses),
      });
    }

    // ── Safe cleanup: remove records for batches whose START YEAR is more
    // than 5 academic years in the past. We parse the numeric year from the
    // batch name (e.g. UGLE2022 → 2022) rather than doing a lexicographic
    // text comparison on academic_year, which was silently deleting UGLE2022
    // records because '2024-2025' < '2024-25' is TRUE character-by-character.
    const currentStartYear = new Date().getFullYear();
    const staleThresholdYear = currentStartYear - 5; // batches from 5+ years ago

    // Fetch distinct batches in cache and delete only those that are stale
    const batchesInCache = await MandatoryCoursesCache.findAll({
      attributes: ['batch'],
      group: ['batch'],
      raw: true,
    });

    for (const { batch } of batchesInCache) {
      const yearMatch = batch.match(/(\d{4})/);
      if (yearMatch && parseInt(yearMatch[1], 10) < staleThresholdYear) {
        await MandatoryCoursesCache.destroy({ where: { batch } });
        console.log(`[MandatoryCoursesCache] Cleaned stale batch: ${batch}`);
      }
    }

    console.log('Mandatory courses cache updated.');
  } catch (error) {
    console.error('Error updating cache:', error);
  }
}

function startCronJob() {
  console.log('Cron job started: Updating mandatory courses cache daily at 1 AM.');
  cron.schedule('0 1 * * *', updateMandatoryCoursesCache);
  updateMandatoryCoursesCache();  // Run immediately
}

module.exports = { startCronJob, updateMandatoryCoursesCache };