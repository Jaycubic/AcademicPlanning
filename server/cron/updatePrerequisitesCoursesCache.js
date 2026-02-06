// server/cron/updatePrerequisitesCoursesCache.js
// Cron job to populate/update prerequisites courses cache from annexure table
// Prereqs are Year 1 courses (Sem 1, Sem 2, Sem 1/2) for Major/Minor

const cron = require('node-cron');
const { Op } = require('sequelize');
const sequelize = require('../config/connection');
const Annexure = require('../models/Annexure');
const PrerequisitesCoursesCache = require('../models/PrerequisitesCoursesCache');
const logger = require('../utils/logger');
require('dotenv').config();

async function updatePrerequisitesCoursesCache() {
  try {
    logger.info('[PrereqCache] Updating prerequisites courses cache...');

    // Fetch relevant records for Major/Minor
    // We fetch all and filter in JS to be "super flexible" as requested
    const annexureData = await Annexure.findAll({
      where: {
        category: { [Op.in]: ['Major', 'Minor'] }
      },
      attributes: ['batch', 'area', 'category', 'course_code', 'semester'],
      raw: true,
    });
    
    // Filter for Year 1 semesters (Sem 1, Sem 2, Sem 1/2, etc.)
    const year1Records = annexureData.filter(r => {
      const sem = (r.semester || '').toLowerCase();
      // Flexible matching for Semester 1 or 2
      const isSem1 = sem.includes('sem') && sem.includes('1');
      const isSem2 = sem.includes('sem') && sem.includes('2');
      return isSem1 || isSem2;
    });

    // Group by batch, area, category
    const cacheMap = {};
    for (const row of year1Records) {
      // Key: batch-area-category
      const key = `${row.batch}-${row.area}-${row.category}`;
      if (!cacheMap[key]) {
        cacheMap[key] = {
          batch: row.batch,
          specialization: row.area,
          category: row.category,
          courses: new Set(),
        };
      }
      cacheMap[key].courses.add(row.course_code);
    }

    // Upsert into cache
    let upsertCount = 0;
    for (const data of Object.values(cacheMap)) {
      await PrerequisitesCoursesCache.upsert({
        batch: data.batch,
        specialization: data.specialization,
        category: data.category,
        prerequisite_courses: Array.from(data.courses),
      });
      upsertCount++;
    }

    logger.info({ upsertCount }, '[PrereqCache] Prerequisites courses cache updated.');
  } catch (error) {
    logger.error(error, '[PrereqCache] Error updating prerequisites cache');
  }
}

function startPrereqCronJob() {
  logger.info('[PrereqCache] Cron job scheduled: Updating prerequisites cache daily at 2 AM.');
  // Schedule for 2 AM (after mandatory courses cache at 1 AM)
  cron.schedule('0 2 * * *', updatePrerequisitesCoursesCache);
  
  // Run once on startup
  updatePrerequisitesCoursesCache();
}

module.exports = startPrereqCronJob;
