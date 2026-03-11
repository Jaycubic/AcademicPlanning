// server/controllers/PgMscAudit/pgLiberalEduAuditController.js
const { Op } = require('sequelize');
const sequelize = require('../../config/connection');
const PgDegreeProgressAudit = require('../../models/PgDegreeProgressAudit');
const PgLiberalEducationCache = require('../../models/PgMscAudit/PgLiberalEducationCache');
const PgLiberalEducationShortfall = require('../../models/PgMscAudit/PgLiberalEducationShortfall');
const auditManager = require('../../services/auditManager'); // Utility if needed for stats, or we can write directly

/**
 * Standardizes term inputs like "Term - 1", "Term- 1", "Term -1" -> "Term-1"
 */
function normalizeTerm(rawPeriod) {
    if (!rawPeriod) return '';
    const match = rawPeriod.match(/Term\s*-\s*(\d+)/i);
    if (match) {
        return `Term-${match[1]}`;
    }
    return rawPeriod.trim();
}

/**
 * Builds an inclusive array of terms. E.g., Term-4 -> [Term-1, Term-2, Term-3, Term-4]
 */
function getInclusiveTerms(targetTerm) {
    const match = targetTerm.match(/Term-(\d+)/i);
    if (!match) return [targetTerm]; // Fallback if not matching pattern

    const maxTerm = parseInt(match[1], 10);
    const terms = [];
    for (let i = 1; i <= maxTerm; i++) {
        terms.push(`Term-${i}`);
    }
    return terms;
}

/**
 * Helper to check pass/fail
 */
function isPass(gradeResult) {
    if (!gradeResult) return false;
    const g = gradeResult.trim().toLowerCase();
    return g === 'pass';
}

exports.triggerLiberalEducationAudit = async (req, res) => {
    try {
        const { batch, academicYear, period } = req.body;
        if (!batch || !academicYear || !period) {
            return res.status(400).json({ message: "Missing required parameters (batch, academicYear, period)." });
        }

        // 1. Target Batches ONLY: PGB and PGC
        if (!batch.startsWith('PGB') && !batch.startsWith('PGC')) {
            return res.status(400).json({ message: "Liberal Education Audit is only applicable for PGB and PGC batches." });
        }

        const lockKey = `PG_LIBERAL_ED:${batch}`;
        if (!auditManager.acquireLock(lockKey)) {
            return res.status(409).json({ message: `Audit for ${batch} is already in progress. Please wait.` });
        }

        try {
            console.log(`[PG Liberal Ed Audit] Starting audit for ${batch} | ${academicYear} | ${period}...`);
            
            const normalizedPeriod = normalizeTerm(period);
            const inclusiveTerms = getInclusiveTerms(normalizedPeriod);
            console.log(`[PG Liberal Ed Audit] Inclusive target periods: ${inclusiveTerms.join(', ')}`);

            // 2. Fetch all required mandatory course codes from cache based on the inclusive terms
            const cacheRecords = await PgLiberalEducationCache.findAll({
                where: {
                    batch,
                    academic_year: academicYear,
                    semester: { [Op.in]: inclusiveTerms }
                },
                attributes: ['mandatory_courses']
            });

            const allMandatoryCourses = new Set();
            cacheRecords.forEach(record => {
                if (record.mandatory_courses) {
                    record.mandatory_courses.forEach(c => allMandatoryCourses.add(c.trim().toUpperCase()));
                }
            });

            console.log(`[PG Liberal Ed Audit] Found ${allMandatoryCourses.size} mandatory Liberal Ed courses for applicable terms.`);

            // 3. Fetch student records
            const studentRecords = await PgDegreeProgressAudit.findAll({
                where: {
                    class_year: batch
                    // We don't filter strictly by academic_year/term here because the student's passing record
                    // might exist in another term, but since it's a progress audit, we group everything they have taken so far.
                },
                attributes: ['student_id', 'student_name', 'course_code', 'grade_result', 'pe_group_name'],
                raw: true
            });

            // 4. Group by student_id
            const studentGroups = {};
            studentRecords.forEach(record => {
                const sid = record.student_id;
                if (!studentGroups[sid]) {
                    studentGroups[sid] = {
                        student_name: record.student_name,
                        liberalEdRecords: []
                    };
                }
                // Filter only 'Liberal Education Courses'
                if (record.pe_group_name && record.pe_group_name.trim() === 'Liberal Education Courses') {
                    studentGroups[sid].liberalEdRecords.push(record);
                }
            });

            const studentIds = Object.keys(studentGroups);
            console.log(`[PG Liberal Ed Audit] Auditing ${studentIds.length} students.`);

            const shortfallsToSave = [];

            // 5. Evaluate Logic Per Student
            studentIds.forEach(sid => {
                const group = studentGroups[sid];
                const studentName = group.student_name;
                const libEdTaken = group.liberalEdRecords;

                const missingCourses = [];
                const failedCourses = [];

                // Convert taken courses into a readily query-able map
                const takingMap = {};
                libEdTaken.forEach(r => {
                    const ccode = r.course_code ? r.course_code.trim().toUpperCase() : '';
                    if (!takingMap[ccode]) {
                        takingMap[ccode] = [];
                    }
                    takingMap[ccode].push(r);
                });

                allMandatoryCourses.forEach(mandatoryCourse => {
                    const recordsForCourse = takingMap[mandatoryCourse];

                    // 1. Missing Course Check
                    if (!recordsForCourse || recordsForCourse.length === 0) {
                        missingCourses.push(mandatoryCourse);
                    } else {
                        // 2. Grade Validation Check
                        // A student might have attempted the course multiple times.
                        // If any attempt is explicitly "Pass", they meet the requirement.
                        // If any attempt is NULL, they are enrolled, they meet the requirement.
                        // Only flag as failed if ALL attempts are evaluated and NOT pass/null.
                        
                        let hasPassedOrEnrolled = false;
                        
                        for (const rec of recordsForCourse) {
                            if (!rec.grade_result) {
                                // is NULL or empty -> currently enrolled -> NOT flagged
                                hasPassedOrEnrolled = true;
                                break;
                            } else if (isPass(rec.grade_result)) {
                                hasPassedOrEnrolled = true;
                                break;
                            }
                        }

                        if (!hasPassedOrEnrolled) {
                            failedCourses.push(mandatoryCourse);
                        }
                    }
                });

                if (missingCourses.length > 0 || failedCourses.length > 0) {
                    shortfallsToSave.push({
                        student_id: sid,
                        student_name: studentName,
                        batch,
                        academic_year: academicYear,
                        period: normalizedPeriod,
                        missing_courses: missingCourses,
                        failed_courses: failedCourses,
                        audit_date: new Date()
                    });
                }
            });

            // 6. Bulk Save the Shortfalls
            await sequelize.transaction(async (t) => {
                await PgLiberalEducationShortfall.destroy({
                    where: { batch, academic_year: academicYear, period: normalizedPeriod },
                    transaction: t
                });

                if (shortfallsToSave.length > 0) {
                    await PgLiberalEducationShortfall.bulkCreate(shortfallsToSave, { transaction: t });
                }
            });

            console.log(`[PG Liberal Ed Audit] Completed. Found shortfalls for ${shortfallsToSave.length} students.`);
            res.status(200).json({ 
                message: "Liberal Education Audit Completed successfully.",
                totalFlagged: shortfallsToSave.length
            });

        } finally {
            auditManager.releaseLock(lockKey);
        }

    } catch (error) {
        console.error('[PG Liberal Ed Audit] Critical error:', error);
        res.status(500).json({ message: "Internal server error during Liberal Education Audit." });
    }
};

exports.fetchLiberalEducationResults = async (req, res) => {
    try {
        const { batch, academicYear, period, page = 1, limit = 1000, search = '' } = req.query;

        console.log(`[PG Liberal Ed Audit] Fetch params: Batch=${batch}, Year=${academicYear}, Term=${period}, Search=${search}`);

        if (!batch) return res.status(400).json({ message: "Batch param is required." });

        const whereClause = { batch };
        if (academicYear) whereClause.academic_year = academicYear;
        // Normalize search term from frontend just in case
        if (period) whereClause.period = normalizeTerm(period);

        if (search && search.trim() !== '') {
            whereClause[Op.or] = [
                { student_name: { [Op.iLike]: `%${search.trim()}%` } },
                { student_id: { [Op.iLike]: `%${search.trim()}%` } }
            ];
        }

        const offset = (page - 1) * limit;

        const { count, rows } = await PgLiberalEducationShortfall.findAndCountAll({
            where: whereClause,
            order: [['student_name', 'ASC']],
            limit: parseInt(limit, 10),
            offset: parseInt(offset, 10)
        });

        res.status(200).json({
            total: count,
            page: parseInt(page, 10),
            totalPages: Math.ceil(count / limit),
            data: rows
        });
    } catch (error) {
        console.error('[PG Liberal Ed Audit] Fetch error:', error);
        res.status(500).json({ message: "Failed to fetch Liberal Education audit results." });
    }
};

exports.getValidAcademicYears = async (req, res) => {
    try {
        const { batch } = req.query;
        if (!batch) return res.status(400).json({ message: "Batch is required." });
        
        // Liberal Education corresponds to cache available years or overall student years
        const years = await PgDegreeProgressAudit.findAll({
            attributes: [[sequelize.fn('DISTINCT', sequelize.col('academic_year')), 'academic_year']],
            where: { class_year: batch },
            order: [['academic_year', 'ASC']],
            raw: true
        });

        res.status(200).json(years.map(y => y.academic_year));
    } catch (error) {
        console.error('[PG Liberal Ed Audit] Valid years error:', error);
        res.status(500).json({ message: "Failed to fetch academic years." });
    }
};

exports.getValidPeriods = async (req, res) => {
    try {
        const { batch, academicYear } = req.query;
        if (!batch || !academicYear) return res.status(400).json({ message: "Batch and Academic Year are required." });

        // Get periods from student records for the specific year
        const periods = await PgDegreeProgressAudit.findAll({
            attributes: [[sequelize.fn('DISTINCT', sequelize.col('term')), 'period']],
            where: { class_year: batch, academic_year: academicYear },
            order: [['period', 'ASC']],
            raw: true
        });

        res.status(200).json(periods.filter(p => p.period).map(p => p.period));
    } catch (error) {
        console.error('[PG Liberal Ed Audit] Valid periods error:', error);
        res.status(500).json({ message: "Failed to fetch periods." });
    }
};
