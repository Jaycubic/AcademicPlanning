// server/cron/updatePgElectiveCourse.js
const cron = require('node-cron');
const sequelize = require('../config/connection');
const Annexure = require('../models/Annexure');
const PgElectiveCourseCache = require('../models/PgMscAudit/PgElectiveCourseCache');
require('dotenv').config();

async function updatePgElectiveCourse() {
    try {
        console.log('[Cron] Updating PG Elective Courses cache...');

        // Fetch all relevant records from Annexure
        const annexureData = await Annexure.findAll({
            where: {
                category: 'Elective Courses'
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
            const existing = await PgElectiveCourseCache.findOne({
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
                await PgElectiveCourseCache.create({
                    batch: data.batch,
                    academic_year: data.academic_year,
                    semester: data.semester,
                    mandatory_courses: Array.from(data.courses)
                });
            }
        }

        console.log('[Cron] PG Elective Courses cache updated successfully.');
    } catch (error) {
        console.error('[Cron Error] Failed to update PG Elective Course cache:', error);
    }
}

function startPgElectiveCourseCronJob() {
    console.log('Cron job started: Updating PG Elective Courses cache daily at 4:00 AM.');
    cron.schedule('0 4 * * *', updatePgElectiveCourse);
    updatePgElectiveCourse(); // Run immediately on startup
}

module.exports = { startPgElectiveCourseCronJob, updatePgElectiveCourse };
