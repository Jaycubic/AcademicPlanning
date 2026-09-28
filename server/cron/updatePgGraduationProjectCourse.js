// server/cron/updatePgGraduationProjectCourse.js
const cron = require('node-cron');
const { Op } = require('sequelize');
const sequelize = require('../config/connection');
const Annexure = require('../models/Annexure');
const PgGraduationProjectCache = require('../models/PgMscAudit/PgGraduationProjectCache');
require('dotenv').config();

async function updatePgGraduationProjectCourse() {
    try {
        console.log('[Cron] Updating PG Graduation Project cache...');

        // Fetch all relevant records from Annexure where category matches Graduation Project
        const annexureData = await Annexure.findAll({
            where: {
                category: {
                    [Op.iLike]: '%Graduation%Project%'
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
            const existing = await PgGraduationProjectCache.findOne({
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
                await PgGraduationProjectCache.create({
                    batch: data.batch,
                    academic_year: data.academic_year,
                    semester: data.semester,
                    mandatory_courses: Array.from(data.courses)
                });
            }
        }

        console.log(`[Cron] PG Graduation Project cache updated successfully. ${Object.keys(cacheMap).length} entries.`);
    } catch (error) {
        console.error('[Cron Error] Failed to update PG Graduation Project cache:', error);
    }
}

function startGraduationProjectCourseCronJob() {
    console.log('Cron job started: Updating PG Graduation Project cache daily at 3:50 AM.');
    cron.schedule('50 3 * * *', updatePgGraduationProjectCourse);
    updatePgGraduationProjectCourse(); // Run immediately on startup
}

module.exports = { startGraduationProjectCourseCronJob, updatePgGraduationProjectCourse };
