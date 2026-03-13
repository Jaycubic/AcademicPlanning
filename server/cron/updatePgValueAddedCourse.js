// server/cron/updatePgValueAddedCourse.js
const cron = require('node-cron');
const { Op } = require('sequelize');
const Annexure = require('../models/Annexure');
const PgValueAddedCache = require('../models/PgMscAudit/PgValueAddedCache');

async function updatePgValueAddedCourse() {
    try {
        console.log('[Cron] Updating PG Value Added Courses cache...');

        const annexureData = await Annexure.findAll({
            where: {
                category: {
                    [Op.iLike]: '%Value Added Courses%'
                }
            },
            attributes: ['batch', 'academic_year', 'semester', 'course_code'],
            raw: true
        });

        const cacheMap = {};

        for (const row of annexureData) {
            const semester = row.semester ? row.semester.replace(/^(Sem\s*-?\s*)?(\d+)$/i, 'Sem $2').trim() : 'Sem 1';
            const key = `${row.batch}-${row.academic_year}-${semester}`;
            
            if (!cacheMap[key]) {
                cacheMap[key] = {
                    batch: row.batch,
                    academic_year: row.academic_year,
                    semester: semester,
                    courses: new Set()
                };
            }
            if (row.course_code) {
                cacheMap[key].courses.add(row.course_code.trim().toUpperCase());
            }
        }

        for (const data of Object.values(cacheMap)) {
            const existing = await PgValueAddedCache.findOne({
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
                await PgValueAddedCache.create({
                    batch: data.batch,
                    academic_year: data.academic_year,
                    semester: data.semester,
                    mandatory_courses: Array.from(data.courses)
                });
            }
        }

        console.log('[Cron] PG Value Added Courses cache updated successfully.');
    } catch (error) {
        console.error('[Cron Error] Failed to update PG Value Added Courses cache:', error);
    }
}

function startPgValueAddedCourseCronJob() {
    console.log('Cron job started: Updating PG Value Added courses cache daily at 4:40 AM.');
    cron.schedule('40 4 * * *', updatePgValueAddedCourse);
    updatePgValueAddedCourse();
}

module.exports = { startPgValueAddedCourseCronJob, updatePgValueAddedCourse };
