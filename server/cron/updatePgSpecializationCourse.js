// server/cron/updatePgSpecializationCourse.js
const cron = require('node-cron');
const { Op } = require('sequelize');
const sequelize = require('../config/connection');
const Annexure = require('../models/Annexure');
const PgSpecializationCache = require('../models/PgMscAudit/PgSpecializationCache');
require('dotenv').config();

async function updatePgSpecializationCourse() {
    try {
        console.log('[Cron] Updating PG Specialization Course cache...');

        // Fetch all relevant records from Annexure where category is 'Specialization Courses'
        const annexureData = await Annexure.findAll({
            where: {
                category: {
                    [Op.iLike]: '%Specialization%Courses%'
                }
            },
            attributes: ['batch', 'academic_year', 'semester', 'area', 'sub_category', 'course_code'],
            raw: true
        });

        const cacheMap = {};

        // Group by batch, academic_year, semester, area and type (sub_category)
        for (const row of annexureData) {
            // Default to 'Major'/'Minor' based on grouping (sub_category often lists "Specialization Major")
            let type = 'Major'; 
            if (row.sub_category && row.sub_category.toLowerCase().includes('minor')) {
                type = 'Minor';
            }

            // Normalize fields
            const area = row.area ? row.area.trim() : 'Unknown';
            const semester = row.semester ? row.semester.replace(/^(Sem\s*-?\s*)?(\d+)$/i, 'Sem $2').trim() : 'Sem 1';
            
            const key = `${row.batch}-${row.academic_year}-${semester}-${area}-${type}`;
            
            if (!cacheMap[key]) {
                cacheMap[key] = {
                    batch: row.batch,
                    academic_year: row.academic_year,
                    semester: semester,
                    area: area,
                    type: type,
                    courses: new Set()
                };
            }
            if (row.course_code) {
                cacheMap[key].courses.add(row.course_code.trim().toUpperCase());
            }
        }

        // Upsert into cache
        for (const data of Object.values(cacheMap)) {
            const existing = await PgSpecializationCache.findOne({
                where: {
                    batch: data.batch,
                    academic_year: data.academic_year,
                    semester: data.semester,
                    area: data.area,
                    type: data.type
                }
            });

            if (existing) {
                await existing.update({
                    mandatory_courses: Array.from(data.courses),
                    updated_at: new Date()
                });
            } else {
                await PgSpecializationCache.create({
                    batch: data.batch,
                    academic_year: data.academic_year,
                    semester: data.semester,
                    area: data.area,
                    type: data.type,
                    mandatory_courses: Array.from(data.courses)
                });
            }
        }

        console.log('[Cron] PG Specialization Course cache updated successfully.');
    } catch (error) {
        console.error('[Cron Error] Failed to update PG Specialization Course cache:', error);
    }
}

function startPgSpecializationCourseCronJob() {
    console.log('Cron job started: Updating PG Specialization courses cache daily at 4:15 AM.');
    cron.schedule('15 4 * * *', updatePgSpecializationCourse);
    updatePgSpecializationCourse(); // Run immediately on startup
}

module.exports = { startPgSpecializationCourseCronJob, updatePgSpecializationCourse };
