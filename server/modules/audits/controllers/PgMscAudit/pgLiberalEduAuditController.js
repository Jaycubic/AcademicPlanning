// server/controllers/PgMscAudit/pgLiberalEduAuditController.js
const { Op } = require('sequelize');
const sequelize = require('../../../../config/connection');
const PgDegreeProgressAudit = require('../../../../models/PgDegreeProgressAudit');
const PgLiberalEducationShortfall = require('../../../../models/PgMscAudit/PgLiberalEducationShortfall');
const { getAuditManager } = require('../../../../utils/AuditManager');
const { liberalEdShortfalls, isFinalYear, requiredLiberalEdCredits } = require('../../../../service/audit/pgRequirementProgress');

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

        const auditManager = getAuditManager();
        const lockKey = `PG_LIBERAL_ED:${batch}`;
        if (!(await auditManager.acquireLock(lockKey))) {
            return res.status(409).json({ message: `Audit for ${batch} is already in progress. Please wait.` });
        }

        try {
            console.log(`[PG Liberal Ed Audit] Starting audit for ${batch} | ${academicYear} | ${period}...`);
            
            const normalizedPeriod = normalizeTerm(period);

            // 2. The requirement is a credit total (the Annexure lists language options side by side, so its
            //    course list cannot be read as "all mandatory"). Enrolled courses count toward it.
            const requiredCredits = requiredLiberalEdCredits(batch);
            const finalYear = isFinalYear(batch, academicYear);

            // 3. Liberal Education rows of this batch, every term so far
            const liberalEdRecords = await PgDegreeProgressAudit.findAll({
                where: {
                    class_year: batch,
                    pe_group_name: 'Liberal Education Courses',
                    enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive', 'Dropped'] }
                },
                attributes: ['student_id', 'student_name', 'course_code', 'grade_result', 'grade', 'credits_offered'],
                raw: true
            });
            console.log(`[PG Liberal Ed Audit] ${liberalEdRecords.length} records; ${requiredCredits} credits required; ${finalYear ? 'credit total checked' : 'first year: failures only'}.`);

            // 4. Evaluate per student
            const flaggedStudents = liberalEdShortfalls(liberalEdRecords, { requiredCredits, finalYear });

            const shortfallsToSave = flaggedStudents.map(f => ({
                student_id: f.student_id,
                student_name: f.student_name,
                batch,
                academic_year: academicYear,
                period: normalizedPeriod,
                missing_courses: f.missing_courses,
                failed_courses: f.failed_courses,
                audit_date: new Date()
            }));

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
