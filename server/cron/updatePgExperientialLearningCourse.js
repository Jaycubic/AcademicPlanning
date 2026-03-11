// server/cron/updatePgExperientialLearningCourse.js
const cron = require('node-cron');
const sequelize = require('../config/connection');
const Annexure = require('../models/Annexure');
const PgExperientialLearningCache = require('../models/PgMscAudit/PgExperientialLearningCache');
require('dotenv').config();

async function updatePgExperientialLearningCourse() {
    try {
        console.log('[Cron] Updating PG Experiential Learning courses cache...');

        // Fetch all relevant records from Annexure
        const annexureData = await Annexure.findAll({
            where: {
                category: 'Experiential Learning Courses'
            },
            attributes: ['batch', 'academic_year', 'semester', 'course_code'],
            raw: true
        });

        const cacheMap = {};

        // Group by batch, academic_year, semester and collect unique course_codes
        for (const row of annexureData) {
            const key = `${row.batch}-${row.academic_year}-${row.semester}`;
            
            if (!cacheMap[key]) {
                cacheMap[key] = {
                    batch: row.batch,
                    academic_year: row.academic_year,
                    semester: row.semester,
                    courses: new Set()
                };
            }
            if (row.course_code) {
                cacheMap[key].courses.add(row.course_code);
            }
        }

        // Upsert into cache
        for (const data of Object.values(cacheMap)) {
            // Check if record exists
            const existing = await PgExperientialLearningCache.findOne({
                where: {
                    batch: data.batch,
                    academic_year: data.academic_year,
                    semester: data.semester
                }
            });

            if (existing) {
                await existing.update({
                    mandatory_courses: Array.from(data.courses),
                    updated_at: new Date()
                });
            } else {
                await PgExperientialLearningCache.create({
                    batch: data.batch,
                    academic_year: data.academic_year,
                    semester: data.semester,
                    mandatory_courses: Array.from(data.courses)
                });
            }
        }

        console.log('[Cron] PG Experiential Learning courses cache updated successfully.');
    } catch (error) {
        console.error('[Cron Error] Failed to update PG Experiential Learning cache:', error);
    }
}

function startExperientialLearningCronJob() {
    console.log('Cron job started: Updating PG Experiential Learning courses cache daily at 3:45 AM.');
    cron.schedule('45 3 * * *', updatePgExperientialLearningCourse);
    updatePgExperientialLearningCourse(); // Run immediately on startup
}

module.exports = { startExperientialLearningCronJob, updatePgExperientialLearningCourse };
