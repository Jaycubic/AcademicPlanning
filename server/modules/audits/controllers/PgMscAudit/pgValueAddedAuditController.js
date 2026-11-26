// server/controllers/PgMscAudit/pgValueAddedAuditController.js
const { Op } = require('sequelize');
const PgDegreeProgressAudit = require('../../../../models/PgDegreeProgressAudit');
const PgValueAddedCache = require('../../../../models/PgMscAudit/PgValueAddedCache');
const PgValueAddedShortfall = require('../../../../models/PgMscAudit/PgValueAddedShortfall');
const auditEngine = require('../../../../service/audit/auditEngine');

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

            // Extract unique students and their info
            const studentMap = {};
            studentRecords.forEach(rec => {
                if (!studentMap[rec.student_id]) {
                    studentMap[rec.student_id] = {
                        student_id: rec.student_id,
                        student_name: rec.student_name,
                        major: '',
                        minor: ''
                    };
                }
            });
            const uniqueStudents = Object.values(studentMap);

            // 3. Evaluate Shortfalls via Rust Engine
            const params = { global_mandates: requiredCourses };
            const flaggedStr = await auditEngine.runPgGlobalMandateAudit(
                JSON.stringify(studentRecords),
                JSON.stringify(uniqueStudents),
                JSON.stringify(params)
            );
            const flaggedStudents = JSON.parse(flaggedStr);

            const shortfallsToInsert = flaggedStudents.map(f => ({
                student_id: f.student_id,
                student_name: f.student_name,
                batch: batch,
                academic_year: academicYear,
                period: period,
                missing_courses: f.missing_courses,
                failed_courses: f.failed_courses,
                audit_date: new Date()
            }));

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
