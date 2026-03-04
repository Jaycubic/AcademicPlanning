// server/cron/updatePgCoreCourses.js
const cron = require('node-cron');
const { Op } = require('sequelize');
const sequelize = require('../config/connection');
const Annexure = require('../models/Annexure');
const PgCoreCourseMandatoryCache = require('../models/PgMscAudit/PgCoreCourseMandatoryCache');
require('dotenv').config();

/**
 * Intelligent normalization for Term and Semester strings.
 * Handles: "Term-1", "Term - 1", "Term1", "Sem 1", "Sem-1"
 */
function normalizePeriod(val) {
  if (!val) return '';
  let s = val.toString().trim();
  
  // Normalize Term-X
  const termMatch = s.match(/Term\s*-?\s*(\d+)/i);
  if (termMatch) return `Term-${termMatch[1]}`;
  
  // Normalize Sem-X
  const semMatch = s.match(/Sem(ester)?\s*-?\s*(\d+)/i);
  if (semMatch) return `Sem-${semMatch[2]}`;
  
  return s;
}

async function updatePgCoreCourses() {
  try {
    console.log('[Cron] Updating PG Core Course Mandatory Cache...');

    const annexureData = await Annexure.findAll({
      where: {
        category: { [Op.iLike]: '%Core Courses%' }
      },
      attributes: ['batch', 'academic_year', 'semester', 'area', 'course_code'],
      raw: true,
    });

    // Group by unique key
    const cacheMap = {};
    for (const row of annexureData) {
      if (!row.area || !row.batch) continue;
      
      const normalizedSem = normalizePeriod(row.semester);
      const key = `${row.batch}|${row.academic_year}|${normalizedSem}|${row.area.trim()}`;
      
      if (!cacheMap[key]) {
        cacheMap[key] = {
          batch: row.batch,
          academic_year: row.academic_year,
          semester: normalizedSem,
          area: row.area.trim(),
          courses: new Set(),
        };
      }
      cacheMap[key].courses.add(row.course_code.trim());
    }

    // Upsert into cache table
    const entries = Object.values(cacheMap);
    for (const entry of entries) {
      await PgCoreCourseMandatoryCache.upsert({
        batch: entry.batch,
        academic_year: entry.academic_year,
        semester: entry.semester,
        area: entry.area,
        mandatory_courses: Array.from(entry.courses),
        updated_at: new Date(),
      });
    }

    console.log(`[Cron] PG Core Course Cache updated with ${entries.length} entries.`);
  } catch (error) {
    console.error('[Cron] Error updating PG core course cache:', error);
  }
}

function startCronJob() {
  console.log('Cron job started: Updating PG Core Course Mandatory Cache daily at 2 AM.');
  // Schedule at 2 AM
  cron.schedule('0 2 * * *', updatePgCoreCourses);
  
  // Run immediately on start
  updatePgCoreCourses();
}

module.exports = { startCronJob, updatePgCoreCourses };
