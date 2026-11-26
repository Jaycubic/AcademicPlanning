// server/controllers/PgMscAudit/pgGraduationProjectAuditController.js
const { Op } = require('sequelize');
const PgDegreeProgressAudit = require('../../../../models/PgDegreeProgressAudit');
const PgGraduationProjectShortfall = require('../../../../models/PgMscAudit/PgGraduationProjectShortfall');
const PgGraduationProjectCache = require('../../../../models/PgMscAudit/PgGraduationProjectCache');
const { getAuditManager } = require('../../../../utils/AuditManager');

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

function normalizePeriod(s) {
    if (!s) return '';
    const termMatch = s.toString().match(/Term\s*-?\s*(\d+)/i);
    if (termMatch) return parseInt(termMatch[1], 10);
    const semMatch = s.toString().match(/Sem(ester)?\s*-?\s*(\d+)/i);
    if (semMatch) return parseInt(semMatch[2], 10);
    return null;
}

/**
 * Builds an inclusive array of terms. E.g., Term-5 -> [Term-1, Term-2, Term-3, Term-4, Term-5]
 */
function getInclusiveTerms(targetTerm) {
    const match = targetTerm.match(/Term-(\d+)/i);
    if (!match) return [targetTerm];

    const maxTerm = parseInt(match[1], 10);
    const terms = [];
    for (let i = 1; i <= maxTerm; i++) {
        terms.push(`Term-${i}`);
    }
    return terms;
}

const pgGraduationProjectAuditController = {

    async triggerGraduationProjectAudit(req, res) {
        let { batch, academicYear, period } = req.body;
        if (!batch || !academicYear || !period) {
            return res.status(400).json({ message: 'Batch, Academic Year, and Period are required' });
        }

        const isPGC = batch.startsWith('PGC');
        if (!isPGC) {
            return res.status(400).json({ message: 'Graduation Project Audit is tracking PGC batches only' });
        }

        const periodNum = normalizePeriod(period);
        if (periodNum === null) {
            return res.status(400).json({ message: 'Invalid period format detected. Must contain a numeric term.' });
        }

        const normalizedPeriod = normalizeTerm(period);
        const inclusiveTerms = getInclusiveTerms(normalizedPeriod);

        const auditManager = getAuditManager();
        let isLocked = false;

        try {
            if (!(await auditManager.acquireLock('PG_GRADUATION_PROJECT', batch))) {
                return res.status(409).json({ message: 'An audit for this batch is already in progress.' });
            }
            isLocked = true;
            console.log(`[PG Graduation Project Audit] Starting audit for ${batch} | ${period}...`);

            // 1. Truncate previous results for this exact context
            await PgGraduationProjectShortfall.destroy({
                where: { batch, academic_year: academicYear, period: period }
            });

            // 2. Look up the annexure cache to find which term(s) graduation project is scheduled
            const gpCacheRecords = await PgGraduationProjectCache.findAll({
                where: {
                    batch,
                    semester: { [Op.in]: inclusiveTerms }
                },
                attributes: ['semester', 'mandatory_courses'],
                raw: true,
            });

            if (gpCacheRecords.length === 0) {
                // No graduation project defined in annexure for this batch up to this term — skip
                console.log(`[PG Graduation Project Audit] No Graduation Project found in annexure cache for ${batch} up to ${period}. Skipping.`);
                return res.status(200).json({
                    message: `Audit skipped. No Graduation Project scheduled up to ${period} for this batch.`,
                    flaggedCount: 0
                });
            }

            // Find the earliest and latest scheduled terms from the cache
            const scheduledTermNums = gpCacheRecords
                .map(r => normalizePeriod(r.semester))
                .filter(t => t !== null)
                .sort((a, b) => a - b);

            const earliestScheduledTerm = scheduledTermNums[0];
            const latestScheduledTerm = scheduledTermNums[scheduledTermNums.length - 1];

            console.log(`[PG Graduation Project Audit] Graduation Project scheduled at term(s): ${scheduledTermNums.join(', ')} for ${batch}. Auditing at term ${periodNum}.`);

            // 3. Fetch All Eligible Students for this batch
            const allStudents = await PgDegreeProgressAudit.findAll({
                where: {
                    class_year: batch,
                    enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] },
                },
                attributes: ['student_id', 'student_name'],
                group: ['student_id', 'student_name'],
                raw: true,
            });

            if (allStudents.length === 0) {
                console.log(`[PG Graduation Project Audit] No active students found for ${batch}.`);
                return res.status(200).json({ message: 'No active students found.', flaggedCount: 0 });
            }

            // 4. Fetch Graduation Project courses for the batch
            const gradProjectRecords = await PgDegreeProgressAudit.findAll({
                where: {
                    class_year: batch,
                    pe_group_name: 'Graduation Project',
                    enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] },
                },
                attributes: ['student_id', 'course_code', 'grade_result', 'my_term'],
                raw: true,
            });

            // Index grad records by student_id
            const gradMap = {};
            for (const rec of gradProjectRecords) {
                if (!gradMap[rec.student_id]) {
                    gradMap[rec.student_id] = [];
                }
                gradMap[rec.student_id].push({
                    code: rec.course_code ? rec.course_code.trim().toUpperCase() : 'GRAD-PROJECT',
                    result: rec.grade_result,
                    termNum: normalizePeriod(rec.my_term)
                });
            }

            // 5. Audit Logic — driven by annexure-scheduled term, not hardcoded
            const shortfallRecords = [];
            for (const student of allStudents) {
                const sId = student.student_id;
                const studentGradRecords = gradMap[sId] || [];

                // Filter valid grad records to only those taken in the scheduled term or later
                const validGradRecords = studentGradRecords.filter(r => r.termNum >= earliestScheduledTerm);

                let missing = [];
                let failed = [];

                if (validGradRecords.length === 0) {
                    // By the scheduled term, they must be enrolled
                    missing.push('Graduation Project');
                } else {
                    // Evaluate grades
                    let hasPassed = validGradRecords.some(r => r.result === 'Pass');

                    if (!hasPassed) {
                        if (periodNum <= latestScheduledTerm) {
                            // In the scheduled term range, NULL/pending is acceptable (means currently enrolled).
                            const hasPending = validGradRecords.some(r => r.result === null || r.result === '');
                            if (!hasPending) {
                                // Has records but none Pass and none Pending = graded and failed
                                failed.push('Graduation Project');
                            }
                        } else {
                            // Past the scheduled term range, MUST have passed. Pending is no longer acceptable.
                            failed.push('Graduation Project');
                        }
                    }
                }

                if (missing.length > 0 || failed.length > 0) {
                    shortfallRecords.push({
                        student_id: sId,
                        student_name: student.student_name,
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
                await PgGraduationProjectShortfall.bulkCreate(shortfallRecords);
            }

            console.log(`[PG Graduation Project Audit] Audit completed for ${batch}. Flagged ${shortfallRecords.length} students.`);
            res.status(200).json({
                message: 'Graduation Project Audit completed successfully.',
                flaggedCount: shortfallRecords.length,
            });

        } catch (error) {
            console.error('[PG Graduation Project Audit] Execution error:', error);
            res.status(500).json({ message: 'Error executing Graduation Project Audit', error: error.message });
        } finally {
            if (isLocked) {
                auditManager.releaseLock('PG_GRADUATION_PROJECT', batch);
            }
        }
    },

    async getGraduationProjectResults(req, res) {
        try {
            const { batch, academicYear, period, page = 1, limit = 100, search = '' } = req.query;
            console.log(`[PG Graduation Project Audit] Fetch results: batch=${batch}, year=${academicYear}, period=${period}, search=${search}`);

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
            const { count, rows } = await PgGraduationProjectShortfall.findAndCountAll({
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
            console.error('[PG Graduation Project Audit] Fetch error:', error);
            res.status(500).json({ message: 'Error fetching results', error: error.message });
        }
    }
};

module.exports = pgGraduationProjectAuditController;
