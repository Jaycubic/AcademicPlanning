// server/controllers/PgMscAudit/pgExperientialLearningAuditController.js
const { Op } = require('sequelize');
const PgDegreeProgressAudit = require('../../models/PgDegreeProgressAudit');
const PgAcademicYears = require('../../models/PgAcademicYears');
const PgExperientialLearningCache = require('../../models/PgMscAudit/PgExperientialLearningCache');
const PgExperientialLearningShortfall = require('../../models/PgMscAudit/PgExperientialLearningShortfall');
const { getAuditManager } = require('../../utils/AuditManager');

function normalizePeriod(s) {
    if (!s) return '';
    const termMatch = s.toString().match(/Term\s*-?\s*(\d+)/i);
    if (termMatch) return `Term-${termMatch[1]}`;
    const semMatch = s.toString().match(/Sem(ester)?\s*-?\s*(\d+)/i);
    if (semMatch) return `Sem-${semMatch[2]}`;
    return s.trim();
}

function getInclusivePeriods(selectedPeriod) {
    const norm = normalizePeriod(selectedPeriod);
    const match = norm.match(/(Term|Sem)-(\d+)/i);
    if (!match) return [norm];

    const type = match[1]; // Term or Sem
    const num = parseInt(match[2]);
    const periods = [];
    for (let i = 1; i <= num; i++) {
        periods.push(`${type}-${i}`);
    }
    return periods;
}

const pgExperientialLearningAuditController = {

    async triggerExperientialLearningAudit(req, res) {
        let { batch, academicYear, period } = req.body;
        if (!batch || !academicYear || !period) {
            return res.status(400).json({ message: 'Batch, Academic Year, and Period are required' });
        }

        const isPGB = batch.startsWith('PGB');
        const isPGC = batch.startsWith('PGC');
        const isMSC = batch.startsWith('MSC');

        if (!isPGB && !isPGC && !isMSC) {
            return res.status(400).json({ message: 'Experiential Learning Audit is only tracking PGB, PGC, and MSC batches' });
        }

        const auditManager = getAuditManager();
        let isLocked = false;

        try {
            if (!auditManager.acquireLock('PG_EXPERIENTIAL_LEARNING', batch)) {
                return res.status(409).json({ message: 'An audit for this batch is already in progress.' });
            }
            isLocked = true;
            console.log(`[PG Experiential Learning Audit] Starting audit for ${batch} | ${period}...`);

            // 1. Truncate previous results for this exact context
            await PgExperientialLearningShortfall.destroy({
                where: { batch, academic_year: academicYear, period: period }
            });

            // 2. Identify Inclusive Periods
            const targetPeriods = getInclusivePeriods(period);
            console.log(`[PG Experiential Learning Audit] Inclusive target periods: ${targetPeriods.join(', ')}`);

            // 3. Compile Target Cache Courses from Annexure
            const cacheRecords = await PgExperientialLearningCache.findAll({
                where: {
                    batch: batch,
                    semester: { [Op.in]: targetPeriods }
                },
                raw: true
            });

            const targetCourses = new Set();
            for (const record of cacheRecords) {
                if (record.mandatory_courses && Array.isArray(record.mandatory_courses)) {
                    record.mandatory_courses.forEach(c => targetCourses.add(c.trim().toUpperCase()));
                }
            }

            if (targetCourses.size === 0) {
                console.log(`[PG Experiential Learning Audit] No mandatory Experiential Learning courses found for ${batch} up to ${period}.`);
                return res.status(200).json({ message: 'No mandatory courses found; audit completed.', flaggedCount: 0 });
            }

            // 4. Fetch Student Records
            const allStudentRecords = await PgDegreeProgressAudit.findAll({
                where: {
                    class_year: batch,
                    pe_group_name: 'Experiential Learning Courses',
                    enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] },
                },
                attributes: ['student_id', 'student_name', 'course_code', 'grade_result', 'grade'],
                raw: true,
            });

            // Group by student_id
            const studentMap = {}; // id -> { name, courses: [{ code, grade, result }] }
            for (const rec of allStudentRecords) {
                if (!studentMap[rec.student_id]) {
                    studentMap[rec.student_id] = {
                        name: rec.student_name,
                        courses: []
                    };
                }
                studentMap[rec.student_id].courses.push({
                    code: rec.course_code ? rec.course_code.trim().toUpperCase() : '',
                    grade: rec.grade,
                    result: rec.grade_result
                });
            }

            // 5. Audit Logic
            const shortfallRecords = [];
            for (const [studentId, data] of Object.entries(studentMap)) {
                const missing = [];
                const failed = [];

                // We need to check if they have satisfied each target course
                targetCourses.forEach(reqCourse => {
                    const matchedCourse = data.courses.find(c => c.code === reqCourse);
                    
                    if (!matchedCourse) {
                        missing.push(reqCourse); // 1.1 Missing Course Check
                    } else {
                        // 1.2 Grade Validation Check
                        // NULL grade_result means currently enrolled -> NOT flagged
                        if (matchedCourse.result !== null && matchedCourse.result !== 'Pass') {
                            failed.push(reqCourse);
                        }
                    }
                });

                if (missing.length > 0 || failed.length > 0) {
                    shortfallRecords.push({
                        student_id: studentId,
                        student_name: data.name,
                        batch: batch,
                        academic_year: academicYear,
                        period: period,
                        missing_courses: missing,
                        failed_courses: failed
                    });
                }
            }

            // 6. Bulk Insert Shortfalls
            if (shortfallRecords.length > 0) {
                await PgExperientialLearningShortfall.bulkCreate(shortfallRecords);
            }

            console.log(`[PG Experiential Learning Audit] Audit completed for ${batch}. Flagged ${shortfallRecords.length} students.`);
            res.status(200).json({
                message: 'Experiential Learning Audit completed successfully.',
                flaggedCount: shortfallRecords.length,
            });

        } catch (error) {
            console.error('[PG Experiential Learning Audit] Execution error:', error);
            res.status(500).json({ message: 'Error executing Experiential Learning Audit', error: error.message });
        } finally {
            if (isLocked) {
                auditManager.releaseLock('PG_EXPERIENTIAL_LEARNING', batch);
            }
        }
    },

    async getExperientialLearningResults(req, res) {
        try {
            const { batch, academicYear, period, page = 1, limit = 100, search = '' } = req.query;
            console.log(`[PG Experiential Learning Audit] Fetch results: batch=${batch}, year=${academicYear}, period=${period}, search=${search}`);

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

            const offset = (page - 1) * limit;
            const { count, rows } = await PgExperientialLearningShortfall.findAndCountAll({
                where,
                order: [['student_id', 'ASC']],
                limit: parseInt(limit),
                offset: parseInt(offset),
                raw: true
            });

            res.json({
                total: count,
                page: parseInt(page),
                totalPages: Math.ceil(count / limit),
                data: rows
            });
        } catch (error) {
            console.error('[PG Experiential Learning Audit] Fetch error:', error);
            res.status(500).json({ message: 'Error fetching results', error: error.message });
        }
    }
};

module.exports = pgExperientialLearningAuditController;
