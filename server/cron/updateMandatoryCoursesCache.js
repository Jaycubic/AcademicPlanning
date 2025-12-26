// server/cron/updateMandatoryCoursesCache.js
// Cron job to populate/update mandatory courses cache from annexure table
// Runs daily or on annexure changes (can be triggered via event)

const cron = require('node-cron');
const { Op, fn, col } = require('sequelize');
const sequelize = require('../config/connection');
const Annexure = require('../models/Annexure');  // Assume Annexure model exists
const MandatoryCoursesCache = require('../models/MandatoryCoursesCache');
require('dotenv').config();

async function updateMandatoryCoursesCache() {
  try {
    console.log('Updating mandatory courses cache...');

    // Get unique combinations: batch, academic_year, semester, area (specialization), category
    const annexureData = await Annexure.findAll({
      where: {
        category: { [Op.in]: ['Major', 'Minor'] },
        attribute: 'Core',
      },
      attributes: [
        'batch',
        'academic_year',
        'semester',
        'area',  // specialization
        'category',
        [fn('DISTINCT', col('course_code')), 'course_code'],
      ],
      group: ['batch', 'academic_year', 'semester', 'area', 'category', 'course_code'],
      raw: true,
    });

    // Group by unique key and collect course_codes
    const cacheMap = {};
    for (const row of annexureData) {
      const key = `${row.batch}-${row.academic_year}-${row.semester}-${row.area}-${row.category}`;
      if (!cacheMap[key]) {
        cacheMap[key] = {
          batch: row.batch,
          academic_year: row.academic_year,
          semester: row.semester,
          specialization: row.area,
          category: row.category,
          courses: [],
        };
      }
      cacheMap[key].courses.push(row.course_code);
    }

    // Upsert into cache
    for (const data of Object.values(cacheMap)) {
      await MandatoryCoursesCache.upsert({
        batch: data.batch,
        academic_year: data.academic_year,
        semester: data.semester,
        specialization: data.specialization,
        category: data.category,
        mandatory_courses: [...new Set(data.courses)],  // Unique
      });
    }

    // Clean old entries (optional, if annexure has historical data)
    await MandatoryCoursesCache.destroy({
      where: {
        academic_year: { [Op.lt]: '2024-25' },  // Adjust as needed
      },
    });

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

module.exports = startCronJob;