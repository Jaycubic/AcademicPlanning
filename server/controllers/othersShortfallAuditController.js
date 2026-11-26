const { Op, fn, col } = require('sequelize');
const sequelize = require('../config/connection');
const DegreeProgressAudit = require('../models/DegreeProgressAudit');
const BatchAcademicYears = require('../models/BatchAcademicYears');
const SpecilizationCoursesPrereq = require('../models/SpecilizationCoursesPrereq');
const OthersShortfall = require('../models/OthersShortfall');
const NegativePrerequisite = require('../models/NegativePrerequisite');
const { Worker } = require('worker_threads');
const path = require('path');
const { CONTROLLERS_DIR } = require('../runtime/paths'); // was __dirname (server/controllers)
const auditEngine = require('../service/audit/auditEngine');
const { buildCohortFilter } = require('../utils/cohortFilter');

// The evaluatePrereqString helper is now offloaded to the native Rust addon Engine.
function evaluatePrereqString(prereqStr, studentCourses, studentCourseLetters, studentMajor, studentMinor, majorNegMap, minorNegMap) {
    if (!prereqStr) return [];
    
    // Normalize string: convert to uppercase and remove all spaces for clean parsing
    const cleanStr = prereqStr.toUpperCase().replace(/\s+/g, '');
    
    // Precedence: We split by '&' (AND) first. All AND groups must be satisfied.
    // Within each AND group, we split by '/' (OR). At least one OR option must be satisfied.
    const andGroups = cleanStr.split('&');
    const missingLog = [];
    
    for (const group of andGroups) {
        if (!group) continue;
        
        const orOptions = group.split('/');
        let groupSatisfied = false;
        
        for (const option of orOptions) {
            const courseCode = option.trim();
            if (!courseCode) continue;
            
            const gradeStatus = studentCourses[courseCode]; 
            // Normalize grade check to be case-insensitive
            const isPass = (val) => typeof val === 'string' && val.trim().toLowerCase() === 'pass';
            const isEnrolled = (val) => val === null || val === '' || (typeof val === 'string' && val.trim().toLowerCase() === 'enrolled');

            if (isPass(gradeStatus) || isEnrolled(gradeStatus)) {
                groupSatisfied = true;
                break;
            }

            // --- Check for Negative Prerequisites (Replacements) ---
            const majorRules = (majorNegMap[studentMajor] || {})[courseCode] || [];
            const minorRules = (minorNegMap[studentMinor] || {})[courseCode] || [];
            
            // Filter rules matching student's specific Minor/Major context
            const applicableMajorRules = majorRules.filter(r => !r.minor || r.minor === studentMinor);
            const applicableMinorRules = minorRules.filter(r => !r.major || r.major === studentMajor);
            
            const allReplacements = [
                ...applicableMajorRules.flatMap(r => r.replacements),
                ...applicableMinorRules.flatMap(r => r.replacements)
            ];
            const uniqueReplacements = [...new Set(allReplacements)];

            const hasValidReplacement = uniqueReplacements.some(repCode => {
                const repGrade = studentCourses[repCode.toUpperCase()];
                return isPass(repGrade) || isEnrolled(repGrade);
            });

            if (hasValidReplacement) {
                groupSatisfied = true;
                break;
            }
        }
        
        if (!groupSatisfied) {
            if (orOptions.length > 1) {
                // If it was an OR group and none were satisfied
                missingLog.push(`Missing one of: ${orOptions.join(' OR ')}`);
            } else {
                // Single requirement
                const courseCode = orOptions[0];
                const gradeStatus = studentCourses[courseCode];
                if (gradeStatus === undefined) {
                    missingLog.push(`Missing: ${courseCode}`);
                } else {
                    const letter = studentCourseLetters[courseCode] || 'F';
                    missingLog.push(`Failed: ${courseCode} (${letter})`);
                }
            }
        }
    }
    
    return missingLog;
}

const othersShortfallAuditController = {
    async triggerAudit(req, res) {
        try {
            const { batch, academicYear, semester, fourthYearIds, cohortMode, auditMode } = req.body;
            // auditMode accepted but OthersShortfall audit is inherently cumulative (tag along)
            if (!batch || !academicYear || !semester) {
                return res.status(400).json({ message: 'Batch, academicYear, and semester required for audit' });
            }
            const cohortFilter = buildCohortFilter(fourthYearIds, cohortMode || 'include');

            // Clean up old records for this batch/year/semester before re-calculating
            console.log(`[OthersShortfall] Starting audit sequence for batch: ${batch}`);
            await OthersShortfall.destroy({
                where: { batch, academic_year: academicYear, semester }
            });

            // LAUNCH DUPLICATE WORKER IN PARALLEL
            console.log(`[OthersShortfall] Spawning Background Worker: Duplicate Course Checker`);
            const duplicateWorkerPromise = new Promise((resolve, reject) => {
                const worker = new Worker(path.join(CONTROLLERS_DIR, '../workers/duplicateCourseWorker.js'), {
                    workerData: { batch, academicYear, semester }
                });
                worker.on('message', resolve);
                worker.on('error', reject);
                worker.on('exit', (code) => {
                    if (code !== 0) reject(new Error(`Duplicate Worker stopped with exit code ${code}`));
                });
            });

            // LAUNCH NEGATIVE PREREQ WORKER IN PARALLEL
            console.log(`[OthersShortfall] Spawning Background Worker: Negative Prereq Checker`);
            const negativeWorkerPromise = new Promise((resolve, reject) => {
                const worker = new Worker(path.join(CONTROLLERS_DIR, '../workers/negativePrereqWorker.js'), {
                    workerData: { batch, academicYear, semester }
                });
                worker.on('message', resolve);
                worker.on('error', reject);
                worker.on('exit', (code) => {
                    if (code !== 0) reject(new Error(`Negative Prereq Worker stopped with exit code ${code}`));
                });
            });

            // 1. Differentiate Year 1 vs Year 2+ using BatchAcademicYears
            const batchInfo = await BatchAcademicYears.findOne({ where: { batch } });
            if (!batchInfo) return res.status(404).json({ message: 'Batch not found in BatchAcademicYears' });

            const validAcademicYears = batchInfo.valid_academic_years;
            const currentYearIndex = validAcademicYears.indexOf(academicYear);

            // 2. Fetch all student records for the batch to build historical profile
            const allStudentRecords = await DegreeProgressAudit.findAll({
                where: {
                    class_year: batch,
                    ...cohortFilter,
                    enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] },
                },
                attributes: ['student_id', 'student_name', 'major', 'minor', 'course_code', 'grade_result', 'grade', 'pe_group_name', 'admission_date'],
                raw: true,
            });

            // 3. Build Student Minor/Major map for extra fields
            const studentMap = {};
            const cleanStr = (val) => val ? val.toString().replace(/Undeclared Major/gi, '').replace(/Undeclared Minor/gi, '').replace(/[\r\n]+/g, ' ').trim() : '';
            
            allStudentRecords.forEach(r => {
                if (!studentMap[r.student_id]) {
                    studentMap[r.student_id] = {
                        major: cleanStr(r.major),
                        minor: cleanStr(r.minor)
                    };
                }
            });

            // 4. Fetch the prereq rules for this batch
            const SpecilizationCoursesPrereq = require('../models/SpecilizationCoursesPrereq');
            const prereqRules = await SpecilizationCoursesPrereq.findAll({
                where: { batch },
                raw: true
            });

            const prereqMap = {};
            prereqRules.forEach(p => {
                if (p.course_code && p.pre_req_course_code) {
                    prereqMap[p.course_code.toUpperCase()] = p.pre_req_course_code;
                }
            });

            // 4.1 Fetch Negative Prerequisite rules
            const negRuleData = await NegativePrerequisite.findAll({
                where: { batch },
                raw: true
            });

            const majorNegMap = {};
            const minorNegMap = {};

            negRuleData.forEach(rule => {
                const replacements = rule.negative_prerequisites ? rule.negative_prerequisites.split(',').map(s => s.trim().toUpperCase()) : [];
                const mainCourse = rule.course_code ? rule.course_code.toUpperCase() : null;

                if (!replacements.length || !mainCourse) return;

                if (rule.major) {
                    if (!majorNegMap[rule.major]) majorNegMap[rule.major] = {};
                    if (!majorNegMap[rule.major][mainCourse]) majorNegMap[rule.major][mainCourse] = [];
                    majorNegMap[rule.major][mainCourse].push({ minor: rule.minor, replacements });
                    
                    replacements.forEach(rep => {
                        if (!majorNegMap[rule.major][rep]) majorNegMap[rule.major][rep] = [];
                        majorNegMap[rule.major][rep].push({ minor: rule.minor, replacements: [mainCourse] });
                    });
                }

                if (rule.minor) {
                    if (!minorNegMap[rule.minor]) minorNegMap[rule.minor] = {};
                    if (!minorNegMap[rule.minor][mainCourse]) minorNegMap[rule.minor][mainCourse] = [];
                    minorNegMap[rule.minor][mainCourse].push({ major: rule.major, replacements });

                    replacements.forEach(rep => {
                        if (!minorNegMap[rule.minor][rep]) minorNegMap[rule.minor][rep] = [];
                        minorNegMap[rule.minor][rep].push({ major: rule.major, replacements: [mainCourse] });
                    });
                }
            });

            // 5. Evaluate each student (For Prerequisites) via Rust Addon
            const params = {
                prereq_map: prereqMap,
                major_neg_map: majorNegMap,
                minor_neg_map: minorNegMap,
            };

            const flaggedStudentsStr = await auditEngine.runOthersShortfallAudit(
                JSON.stringify(allStudentRecords),
                JSON.stringify(params)
            );
            const flaggedStudents = JSON.parse(flaggedStudentsStr);

            let flaggedCount = 0;
            const results = [];

            for (const f of flaggedStudents) {
                const studentId = f.student_id;
                const data = studentMap[studentId]; // safe to reference local data for extra fields if needed

                await OthersShortfall.create({
                    student_id: studentId,
                    student_name: f.student_name,
                    batch: batch,
                    academic_year: academicYear,
                    semester: semester,
                    major: data ? data.major : '',
                    minor: data ? data.minor : '',
                    shortfall_detail: f.shortfall_detail
                });

                flaggedCount++;
                results.push({
                    studentId,
                    studentName: f.student_name,
                    shortfall_detail: f.shortfall_detail
                });
            }

            console.log(`[OthersShortfall] Main Thread: Prerequisite checks complete. Awaiting Workers...`);

            // JOIN THREADS: Await Background Workers completion
            const [duplicateWorkerResult, negativeWorkerResult] = await Promise.all([
                duplicateWorkerPromise,
                negativeWorkerPromise
            ]);

            if (!duplicateWorkerResult.success) {
                console.error("[OthersShortfall] Duplicate Worker Thread encountered an error:", duplicateWorkerResult.error);
            } else {
                flaggedCount += duplicateWorkerResult.flaggedCount || 0;
                results.push(...(duplicateWorkerResult.results || []));
            }

            if (!negativeWorkerResult.success) {
                console.error("[OthersShortfall] Negative Prereq Worker Thread encountered an error:", negativeWorkerResult.error);
            } else {
                flaggedCount += negativeWorkerResult.flaggedCount || 0;
                results.push(...(negativeWorkerResult.results || []));
            }

            console.log(`[OthersShortfall] Audit Fully Compiled. Total Flags: ${flaggedCount}`);

            // Socket update
            try {
                const { getIo } = require('../socket');
                const io = getIo();
                io.emit('auditUpdate', { type: 'OTHERS_SHORTFALL', batch, academicYear, semester });
            } catch (e) {
                console.error('Socket emit failed', e);
            }

            res.json({
                message: 'OthersShortfall audit completed successfully',
                flaggedCount,
                results
            });

        } catch (error) {
            console.error('[OthersShortfall Audit] ERROR:', error);
            res.status(500).json({ message: 'Error triggering audit', error: error.message });
        }
    },

    async getAuditData(req, res) {
        try {
            const { batch, academicYear, semester, page = 1, limit = 100, search = '' } = req.query;

            const where = {};
            if (batch) where.batch = batch;
            if (academicYear) where.academic_year = academicYear;
            if (semester) where.semester = semester;

            if (search) {
                where.student_name = { [Op.iLike]: `%${search}%` };
            }

            const offset = (parseInt(page) - 1) * parseInt(limit);
            
            const { count, rows } = await OthersShortfall.findAndCountAll({
                where,
                limit: parseInt(limit),
                offset,
                order: [['student_name', 'ASC']]
            });

            res.json({
                data: rows,
                total: count,
                page: parseInt(page),
                pages: Math.ceil(count / limit)
            });
            
        } catch (error) {
            console.error('Error fetching OthersShortfall data:', error);
            res.status(500).json({ message: 'Error fetching audit data', error: error.message });
        }
    }
};

module.exports = othersShortfallAuditController;
