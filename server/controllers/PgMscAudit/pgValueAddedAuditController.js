// server/controllers/PgMscAudit/pgValueAddedAuditController.js
const { Op } = require('sequelize');
const PgDegreeProgressAudit = require('../../models/PgDegreeProgressAudit');
const PgValueAddedCache = require('../../models/PgMscAudit/PgValueAddedCache');
const PgValueAddedShortfall = require('../../models/PgMscAudit/PgValueAddedShortfall');

const pgValueAddedAuditController = {
    async triggerValueAddedAudit(req, res) {
        let { batch, academicYear, period } = req.body;

        if (!batch || !academicYear || !period) {
            console.error('[PG Value Added Audit] Missing required parameters.');
            return res.status(400).json({ message: 'batch, academicYear, and period are required.' });
        }

        try {
            console.log(`[PG Value Added Audit] Starting audit for Batch: ${batch}, Year: ${academicYear}, Period: ${period}`);

            // 1. Get Cache for this batch/year
            // Use Inclusive Law for terms: e.g. "Term-2" => ["Sem 1", "Sem 2"]
            const targetTermMatch = period.match(/\d+/);
            const targetTermNumber = targetTermMatch ? parseInt(targetTermMatch[0], 10) : 1;
            
            const inclusiveTerms = [];
            for (let i = 1; i <= targetTermNumber; i++) {
                inclusiveTerms.push(`Sem ${i}`);
            }

            console.log(`[PG Value Added Audit] Inclusive terms filtering: ${inclusiveTerms.join(', ')}`);

            const cacheData = await PgValueAddedCache.findAll({
                where: {
                    batch,
                    academic_year: academicYear,
                    semester: { [Op.in]: inclusiveTerms }
                },
                attributes: ['mandatory_courses']
            });

            if (!cacheData || cacheData.length === 0) {
                console.warn(`[PG Value Added Audit] No mandatory Value Added cache found for ${batch} ${academicYear}. Clearing shortfalls.`);
                await PgValueAddedShortfall.destroy({ where: { batch, academic_year: academicYear, period } });
                return res.status(200).json({ message: 'No mandatory courses found for this period. Audit complete.', flaggedCount: 0 });
            }

            // Aggregate all required courses
            let requiredCourses = new Set();
            for (const cache of cacheData) {
                if (cache.mandatory_courses && Array.isArray(cache.mandatory_courses)) {
                    cache.mandatory_courses.forEach(c => requiredCourses.add(c.trim().toUpperCase()));
                }
            }
            requiredCourses = Array.from(requiredCourses);
            console.log(`[PG Value Added Audit] Requires ${requiredCourses.length} unique courses: ${requiredCourses.join(', ')}`);

            if (requiredCourses.length === 0) {
                await PgValueAddedShortfall.destroy({ where: { batch, academic_year: academicYear, period } });
                return res.status(200).json({ message: 'No required courses found. Audit complete.', flaggedCount: 0 });
            }

            // 2. Fetch Student Records (PGB and PGC)
            const studentRecords = await PgDegreeProgressAudit.findAll({
                where: {
                    class_year: batch,
                    pe_group_name: {
                        [Op.or]: [
                            { [Op.iLike]: '%Value Added%' },
                            { [Op.iLike]: '%Value Added Courses%' }
                        ]
                    }
                },
                attributes: ['student_id', 'student_name', 'course_code', 'grade_result']
            });

            console.log(`[PG Value Added Audit] Fetched ${studentRecords.length} student records representing Value Added completed/enrolled courses.`);

            // Group by student
            const studentMap = {};
            for (const record of studentRecords) {
                const sid = record.student_id;
                if (!studentMap[sid]) {
                    studentMap[sid] = {
                        student_id: sid,
                        student_name: record.student_name,
                        completed: new Set(),
                        enrolled: new Set(),
                        failed: new Set()
                    };
                }

                const cCode = record.course_code ? record.course_code.trim().toUpperCase() : null;
                if (!cCode) continue;

                const grade = record.grade_result ? record.grade_result.trim().toUpperCase() : null;

                if (!grade) {
                    // NULL grade means currently enrolled, not a failure
                    studentMap[sid].enrolled.add(cCode);
                } else if (grade === 'PASS' || grade === 'P') {
                    studentMap[sid].completed.add(cCode);
                } else {
                    studentMap[sid].failed.add(cCode);
                }
            }

            // 3. Evaluate Shortfalls
            const shortfallsToInsert = [];

            for (const sid in studentMap) {
                const student = studentMap[sid];
                const missing = [];
                const failed = [];

                for (const reqCourse of requiredCourses) {
                    if (student.completed.has(reqCourse)) {
                        continue; // Satisfied
                    } else if (student.enrolled.has(reqCourse)) {
                        continue; // Currently enrolled, no shortfall
                    } else if (student.failed.has(reqCourse)) {
                        failed.push(reqCourse); // Explicit failure
                    } else {
                        missing.push(reqCourse); // Missing entirely
                    }
                }

                if (missing.length > 0 || failed.length > 0) {
                    shortfallsToInsert.push({
                        student_id: student.student_id,
                        student_name: student.student_name,
                        batch,
                        academic_year: academicYear,
                        period,
                        missing_courses: missing,
                        failed_courses: failed,
                        audit_date: new Date()
                    });
                }
            }

            console.log(`[PG Value Added Audit] Found ${shortfallsToInsert.length} flagged students.`);

            // 4. Update Database
            await PgValueAddedShortfall.destroy({
                where: { batch, academic_year: academicYear, period }
            });

            if (shortfallsToInsert.length > 0) {
                await PgValueAddedShortfall.bulkCreate(shortfallsToInsert);
            }

            res.status(200).json({
                message: 'Audit completed successfully',
                flaggedCount: shortfallsToInsert.length
            });

        } catch (error) {
            console.error('[PG Value Added Audit] Error triggering audit:', error);
            res.status(500).json({ message: 'Failed to run Value Added audit', error: error.message });
        }
    },

    async getValueAddedResults(req, res) {
        try {
            const { batch, academicYear, period, page = 1, limit = 100, search = '' } = req.query;
            console.log(`[PG Value Added Audit] Fetch results: batch=${batch}, year=${academicYear}, period=${period}, search=${search}`);

            const where = {};
            if (batch) where.batch = batch;
            if (academicYear) where.academic_year = academicYear;
            if (period) where.period = period;
            
            if (search) {
                where[Op.or] = [
                    { student_name: { [Op.iLike]: `%${search}%` } },
                    { student_id: { [Op.iLike]: `%${search}%` } }
                ];
            }

            const totalCount = await PgValueAddedShortfall.count({ where, distinct: true, col: 'student_id' });
            
            const offset = (page - 1) * limit;
            const rows = await PgValueAddedShortfall.findAll({
                where,
                order: [['student_id', 'ASC']],
                limit: parseInt(limit),
                offset: parseInt(offset),
                raw: true
            });

            res.json({
                data: rows,
                total: totalCount,
                page: parseInt(page),
                totalPages: Math.ceil(totalCount / limit)
            });

        } catch (error) {
            console.error('[PG Value Added Audit] Error fetching results:', error);
            res.status(500).json({ message: 'Failed to fetch results' });
        }
    }
};

module.exports = pgValueAddedAuditController;
