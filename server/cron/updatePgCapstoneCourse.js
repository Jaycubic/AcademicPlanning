// server/cron/updatePgCapstoneCourse.js
const cron = require('node-cron');
const { Op } = require('sequelize');
const sequelize = require('../config/connection');
const Annexure = require('../models/Annexure');
const PgCapstoneCourseCache = require('../models/PgMscAudit/PgCapstoneCourseCache');
require('dotenv').config();

async function updatePgCapstoneCourse() {
    try {
        console.log('[Cron] Updating PG Capstone Course cache...');

        // Fetch all relevant records from Annexure where category is like 'Capstone Courses' mapped strictly
        const annexureData = await Annexure.findAll({
            where: {
                category: {
                    [Op.iLike]: '%Capstone%Courses%'
                }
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
                cacheMap[key].courses.add(row.course_code.trim().toUpperCase());
            }
        }

        // Upsert into cache
        for (const data of Object.values(cacheMap)) {
            const existing = await PgCapstoneCourseCache.findOne({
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
                await PgCapstoneCourseCache.create({
                    batch: data.batch,
                    academic_year: data.academic_year,
                    semester: data.semester,
                    mandatory_courses: Array.from(data.courses)
                });
            }
        }

        console.log('[Cron] PG Capstone Course cache updated successfully.');
    } catch (error) {
        console.error('[Cron Error] Failed to update PG Capstone Course cache:', error);
    }
}

function startCapstoneCourseCronJob() {
    console.log('Cron job started: Updating PG Capstone courses cache daily at 3:45 AM.');
    cron.schedule('45 3 * * *', updatePgCapstoneCourse);
    updatePgCapstoneCourse(); // Run immediately on startup
}

module.exports = { startCapstoneCourseCronJob, updatePgCapstoneCourse };
