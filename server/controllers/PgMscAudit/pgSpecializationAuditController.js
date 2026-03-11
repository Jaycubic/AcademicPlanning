// server/controllers/PgMscAudit/pgSpecializationAuditController.js
const { Op } = require('sequelize');
const sequelize = require('../../config/connection');

const PgDegreeProgressAudit = require('../../models/PgDegreeProgressAudit');
const PgSpecializationCache = require('../../models/PgMscAudit/PgSpecializationCache');
const PgSpecializationMajorShortfall = require('../../models/PgMscAudit/PgSpecializationMajorShortfall');
const PgSpecializationMinorShortfall = require('../../models/PgMscAudit/PgSpecializationMinorShortfall');

const NegativePrerequisite = require('../../models/NegativePrerequisite');
const PrerequisitesCoursesCache = require('../../models/PrerequisitesCoursesCache');
const StudyAbroad = require('../../models/StudyAbroad');
const Annexure = require('../../models/Annexure');
const { getAuditManager } = require('../../utils/AuditManager');

// Helper Methods
function normalizeTerm(rawPeriod) {
    if (!rawPeriod) return '';
    const matchTerm = rawPeriod.match(/Term\s*-\s*(\d+)/i);
    if (matchTerm) return `Term-${matchTerm[1]}`;
    
    const matchSem = rawPeriod.match(/Sem\s*-\s*(\d+)/i);
    if (matchSem) return `Sem-${matchSem[1]}`;
    
    return rawPeriod.trim();
}

/**
 * Builds an inclusive array of terms/sems. E.g., Term-4 -> [Term-1, Term-2, Term-3, Term-4]
 */
function getInclusivePeriods(targetPeriod) {
    const match = targetPeriod.match(/(Term|Sem)-(\d+)/i);
    if (!match) return [targetPeriod];

    const prefix = match[1]; // Term or Sem
    const maxNum = parseInt(match[2], 10);
    const periods = [];
    
    // PG Specialization Cache expects 'Sem 1', 'Sem 2' format because that's how it's mapped in annexure
    for (let i = 1; i <= maxNum; i++) {
        if (prefix.toLowerCase() === 'sem') {
            periods.push(`Sem ${i}`); // Cache format for Semesters
        } else {
            periods.push(`Term-${i}`); // Cache format for Terms if any
            periods.push(`Sem ${i}`); // Fallback in case Annexure uses Sem 1 for Term-1 batches (common)
        }
    }
    return periods;
}

function isPass(gradeResult) {
    if (!gradeResult) return false;
    return gradeResult.trim().toLowerCase() === 'pass';
}

function parseMandatoryCourses(raw) {
    if (!raw) return [];
    if (Array.isArray(raw)) return raw;
    if (typeof raw === 'string') {
      const cleaned = raw.replace(/^\{|\}$/g, '');
      if (!cleaned) return [];
      return cleaned.split(',').map(s => s.trim().replace(/^"|"$/g, '').toUpperCase());
    }
    return [];
}


exports.triggerSpecializationAudit = async (req, res) => {
    const { batch, academicYear, period } = req.body;
    
    if (!batch || !academicYear || !period) {
        return res.status(400).json({ message: "Missing required parameters (batch, academicYear, period)." });
    }

    const auditManager = getAuditManager();
    const lockKey = `PG_SPEC:${batch}`;
    
    if (!auditManager.acquireLock(lockKey)) {
        return res.status(409).json({ message: `Audit for ${batch} is already in progress. Please wait.` });
    }

    try {
        console.log(`[PG Spec Audit] Starting audit for ${batch} | ${academicYear} | ${period}...`);
        const normalizedPeriod = normalizeTerm(period);
        const inclusivePeriods = getInclusivePeriods(normalizedPeriod);

        // 1. CLEAR Old Shortfalls
        await sequelize.transaction(async (t) => {
            await PgSpecializationMajorShortfall.destroy({
                where: { batch, academic_year: academicYear, period: normalizedPeriod },
                transaction: t
            });
            await PgSpecializationMinorShortfall.destroy({
                where: { batch, academic_year: academicYear, period: normalizedPeriod },
                transaction: t
            });
        });

        // 2. Fetch ALL Students & Course History
        const allStudentRecords = await PgDegreeProgressAudit.findAll({
            where: {
                class_year: batch,
                enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] },
            },
            attributes: ['student_id', 'student_name', 'major', 'minor', 'course_code', 'grade_result', 'grade'],
            raw: true,
        });

        const studentMap = {};
        allStudentRecords.forEach(r => {
            // Remove hashtags dynamically
            if (r.course_code) r.course_code = r.course_code.replace(/#+$/, '').trim().toUpperCase();

            // Clean Major/Minor
            const cleanStr = (val) => {
                if (!val) return '';
                return val.toString()
                    .replace(/Undeclared Major/gi, '')
                    .replace(/Undeclared Minor/gi, '')
                    .replace(/[\r\n]+/g, ' ').trim();
            };

            const sid = r.student_id;
            if (!studentMap[sid]) {
                studentMap[sid] = {
                    student_name: r.student_name,
                    major: cleanStr(r.major),
                    minor: cleanStr(r.minor),
                    courses: {}, // store grade_result (Pass, Fail, null)
                    courseLetters: {} // store exact letter grade
                };
            }

            const currentGrade = studentMap[sid].courses[r.course_code];
            const newGrade = r.grade_result;

            const isEnrolled = (val) => val === null || val === '';

            let shouldUpdate = false;
            if (currentGrade === undefined) {
                shouldUpdate = true;
            } else if (!isPass(currentGrade)) {
                if (isPass(newGrade)) {
                    shouldUpdate = true;
                } else if (isEnrolled(newGrade) && !isEnrolled(currentGrade)) {
                    shouldUpdate = true;
                }
            }

            if (shouldUpdate) {
                studentMap[sid].courses[r.course_code] = newGrade;
                studentMap[sid].courseLetters[r.course_code] = r.grade;
            }
        });

        const studentIds = Object.keys(studentMap);
        console.log(`[PG Spec Audit] Tracking ${studentIds.length} students.`);

        // 3. CACHES INTERDEPENDENCIES 
        // a) Study Abroad Overrides
        const studyAbroadRecords = await StudyAbroad.findAll({ where: { batch }, raw: true });
        const studyAbroadMap = {};
        studyAbroadRecords.forEach(sa => {
            if (!studyAbroadMap[sa.student_id]) studyAbroadMap[sa.student_id] = new Set();
            if (sa.flame_course_mapped) {
                studyAbroadMap[sa.student_id].add(sa.flame_course_mapped.trim().toUpperCase());
            }
        });

        // b) Prerequisite Arrays (Pre-requisites courses cache)
        const prereqCacheData = await PrerequisitesCoursesCache.findAll({ where: { batch }, raw: true });
        const prereqCacheMap = {};
        prereqCacheData.forEach(p => {
            prereqCacheMap[`${p.specialization}|${p.category}`] = p.prerequisite_courses || [];
        });

        // c) Short names context
        const annexureData = await Annexure.findAll({
            where: { batch },
            attributes: ['course_code', 'short_name', 'area', 'category'],
            raw: true
        });
        const shortNameContextMap = {};
        annexureData.forEach(a => {
            if (a.course_code && a.area && a.category) {
                const area = a.area.trim();
                const cat = a.category.trim();
                if (!shortNameContextMap[area]) shortNameContextMap[area] = {};
                if (!shortNameContextMap[area][cat]) shortNameContextMap[area][cat] = {};
                shortNameContextMap[area][cat][a.course_code.toUpperCase()] = a.short_name;
            }
        });

        // d) Negative Prerequisites (Forward & Reverse substitution)
        const negRuleData = await NegativePrerequisite.findAll({ where: { batch }, raw: true });
        const majorNegMap = {};
        const minorNegMap = {};

        negRuleData.forEach(rule => {
            if (rule.negative_prerequisites && rule.negative_prerequisites.includes('S0CY281')) {
                rule.negative_prerequisites = rule.negative_prerequisites.replace(/S0CY281/g, 'SOCY281');
            }

            const replacements = rule.negative_prerequisites ? rule.negative_prerequisites.split(',').map(s => s.trim().toUpperCase()) : [];
            const mainCourse = rule.course_code ? rule.course_code.toUpperCase() : null;

            if (!replacements.length || !mainCourse) return;

            // Major rules
            if (rule.major) {
                if (!majorNegMap[rule.major]) majorNegMap[rule.major] = {};
                // Forward
                if (!majorNegMap[rule.major][mainCourse]) majorNegMap[rule.major][mainCourse] = [];
                majorNegMap[rule.major][mainCourse].push({ minor: rule.minor, replacements });
                // Reverse
                replacements.forEach(rep => {
                    if (!majorNegMap[rule.major][rep]) majorNegMap[rule.major][rep] = [];
                    majorNegMap[rule.major][rep].push({ minor: rule.minor, replacements: [mainCourse] });
                });
            }

            // Minor rules
            if (rule.minor) {
                if (!minorNegMap[rule.minor]) minorNegMap[rule.minor] = {};
                // Forward
                if (!minorNegMap[rule.minor][mainCourse]) minorNegMap[rule.minor][mainCourse] = [];
                minorNegMap[rule.minor][mainCourse].push({ major: rule.major, replacements });
                // Reverse
                replacements.forEach(rep => {
                    if (!minorNegMap[rule.minor][rep]) minorNegMap[rule.minor][rep] = [];
                    minorNegMap[rule.minor][rep].push({ major: rule.major, replacements: [mainCourse] });
                });
            }
        });

        // 4. FETCH MANDATORY CACHE (Accumulate across inclusive periods)
        const mandatesCache = await PgSpecializationCache.findAll({
            where: {
                batch,
                academic_year: academicYear,
                semester: { [Op.in]: inclusivePeriods }
            },
            raw: true
        });

        const accumulatedMandateMap = {};
        mandatesCache.forEach(m => {
            const key = `${m.area}|${m.type}`; // e.g. "Finance|Major"
            const courses = parseMandatoryCourses(m.mandatory_courses);
            if (!accumulatedMandateMap[key]) accumulatedMandateMap[key] = new Set();
            courses.forEach(c => accumulatedMandateMap[key].add(c));
        });

        // 5. EVALUATE EACH STUDENT
        const majorShortfallsToSave = [];
        const minorShortfallsToSave = [];

        studentIds.forEach((studentId, idx) => {
            if (idx % 50 === 0) auditManager.updateProgress(lockKey, (idx / studentIds.length) * 100);

            const data = studentMap[studentId];

            // ------------------
            // A) MAJOR AUDIT
            // ------------------
            if (data.major && data.major !== 'Undeclared Major') {
                const missing = [];
                const failed = [];
                const requirements = Array.from(accumulatedMandateMap[`${data.major}|Major`] || []);

                requirements.forEach(reqCode => {
                    const grade = data.courses[reqCode];

                    // 1. Is it Passed or Enrolled?
                    if (isPass(grade) || grade === null || grade === '') return;

                    // 2. Study Abroad
                    const saMap = studyAbroadMap[studentId];
                    if (saMap && saMap.has(reqCode)) return;

                    // 3. Negative Prerequisites Substitution
                    const rules = (majorNegMap[data.major] || {})[reqCode] || [];
                    
                    const applicableRules = rules.filter(r => {
                        // Independent major logic, ignore minor constraint or strictly enforce if needed
                        // For flexibility, we allow all major rules
                        return true;
                    });
                    
                    const allReplacements = applicableRules.flatMap(r => r.replacements);
                    const uniqueReplacements = [...new Set(allReplacements)];

                    const hasPassedReplacement = uniqueReplacements.some(repCode => {
                        const repGrade = data.courses[repCode];
                        return isPass(repGrade) || repGrade === null || repGrade === '';
                    });

                    if (hasPassedReplacement) return; // Substitition passed

                    // Genuine Shortfall
                    if (grade === undefined) {
                        missing.push(reqCode);
                    } else {
                        const letter = data.courseLetters[reqCode] || 'F';
                        failed.push(`${reqCode} (${letter})`);
                    }
                });

                // MAJOR Prerequisites verification
                const prereqs = prereqCacheMap[`${data.major}|Major`] || [];
                if (prereqs.length > 0) {
                    const corePrereqs = prereqs.filter(p => {
                        const sn = (shortNameContextMap[data.major] && shortNameContextMap[data.major]['Major']) ? shortNameContextMap[data.major]['Major'][p] : null;
                        return sn === 'MjCo';
                    });

                    corePrereqs.forEach(p => {
                        const status = data.courses[p];
                        const isSatisfied = isPass(status) || status === null || status === '';
                        if (!isSatisfied) {
                            const letter = data.courseLetters[p] || 'F';
                            const isFail = typeof status === 'string' && !isPass(status);
                            const label = isFail ? `(Missing Core: ${p} (${letter}))` : `(Missing Core: ${p})`;
                            
                            if (isFail) failed.push(label);
                            else missing.push(label);
                        }
                    });
                }

                if (missing.length > 0 || failed.length > 0) {
                    majorShortfallsToSave.push({
                        student_id: studentId,
                        student_name: data.student_name,
                        batch,
                        academic_year: academicYear,
                        period: normalizedPeriod,
                        major: data.major,
                        missing_courses: missing,
                        failed_courses: failed,
                        audit_date: new Date()
                    });
                }
            }

            // ------------------
            // B) MINOR AUDIT
            // ------------------
            if (data.minor && data.minor !== 'Undeclared Minor') {
                const missing = [];
                const failed = [];
                const requirements = Array.from(accumulatedMandateMap[`${data.minor}|Minor`] || []);

                requirements.forEach(reqCode => {
                    const grade = data.courses[reqCode];

                    if (isPass(grade) || grade === null || grade === '') return;

                    const saMap = studyAbroadMap[studentId];
                    if (saMap && saMap.has(reqCode)) return;

                    const rules = (minorNegMap[data.minor] || {})[reqCode] || [];
                    const allReplacements = rules.flatMap(r => r.replacements);
                    const uniqueReplacements = [...new Set(allReplacements)];

                    const hasPassedReplacement = uniqueReplacements.some(repCode => {
                        const repGrade = data.courses[repCode];
                        return isPass(repGrade) || repGrade === null || repGrade === '';
                    });

                    if (hasPassedReplacement) return;

                    if (grade === undefined) {
                        missing.push(reqCode);
                    } else {
                        const letter = data.courseLetters[reqCode] || 'F';
                        failed.push(`${reqCode} (${letter})`);
                    }
                });

                // MINOR Prerequisites verification
                const prereqs = prereqCacheMap[`${data.minor}|Minor`] || [];
                if (prereqs.length > 0) {
                    const corePrereqs = prereqs.filter(p => {
                        const sn = (shortNameContextMap[data.minor] && shortNameContextMap[data.minor]['Minor']) ? shortNameContextMap[data.minor]['Minor'][p] : null;
                        return sn === 'MiCo';
                    });

                    corePrereqs.forEach(p => {
                        const status = data.courses[p];
                        const isSatisfied = isPass(status) || status === null || status === '';
                        if (!isSatisfied) {
                            const letter = data.courseLetters[p] || 'F';
                            const isFail = typeof status === 'string' && !isPass(status);
                            const label = isFail ? `(Missing Core: ${p} (${letter}))` : `(Missing Core: ${p})`;
                            
                            if (isFail) failed.push(label);
                            else missing.push(label);
                        }
                    });
                }

                if (missing.length > 0 || failed.length > 0) {
                    minorShortfallsToSave.push({
                        student_id: studentId,
                        student_name: data.student_name,
                        batch,
                        academic_year: academicYear,
                        period: normalizedPeriod,
                        minor: data.minor,
                        missing_courses: missing,
                        failed_courses: failed,
                        audit_date: new Date()
                    });
                }
            }
        });

        // 6. SAVE SHORTFALLS
        if (majorShortfallsToSave.length > 0) {
            await PgSpecializationMajorShortfall.bulkCreate(majorShortfallsToSave);
        }
        if (minorShortfallsToSave.length > 0) {
            await PgSpecializationMinorShortfall.bulkCreate(minorShortfallsToSave);
        }

        auditManager.updateProgress(lockKey, 100);
        console.log(`[PG Spec Audit] Complete. Major Flags: ${majorShortfallsToSave.length}, Minor Flags: ${minorShortfallsToSave.length}`);
        
        res.status(200).json({
            message: "Specialization audit completed successfully.",
            majorFlaggedCount: majorShortfallsToSave.length,
            minorFlaggedCount: minorShortfallsToSave.length
        });

    } catch (error) {
        console.error('[PG Spec Audit] Critical Error:', error);
        res.status(500).json({ message: "Failed to run Specialization Audit." });
    } finally {
        auditManager.releaseLock(lockKey);
    }
};

exports.fetchSpecializationMajorResults = async (req, res) => {
    try {
        const { batch, academicYear, period, page = 1, limit = 1000, search = '' } = req.query;
        if (!batch) return res.status(400).json({ message: "Batch param is required." });

        const whereClause = { batch };
        if (academicYear) whereClause.academic_year = academicYear;
        if (period) whereClause.period = normalizeTerm(period);
        if (search) {
            whereClause[Op.or] = [
                { student_name: { [Op.iLike]: `%${search}%` } },
                { student_id: { [Op.iLike]: `%${search}%` } }
            ];
        }

        const offset = (page - 1) * limit;
        const { count, rows } = await PgSpecializationMajorShortfall.findAndCountAll({
            where: whereClause,
            order: [['student_name', 'ASC']],
            limit: parseInt(limit, 10),
            offset: parseInt(offset, 10)
        });

        res.status(200).json({ total: count, data: rows });
    } catch (error) {
        console.error('[PG Spec Audit] Major fetch error:', error);
        res.status(500).json({ message: "Failed to fetch Major audit results." });
    }
};

exports.fetchSpecializationMinorResults = async (req, res) => {
    try {
        const { batch, academicYear, period, page = 1, limit = 1000, search = '' } = req.query;
        if (!batch) return res.status(400).json({ message: "Batch param is required." });

        const whereClause = { batch };
        if (academicYear) whereClause.academic_year = academicYear;
        if (period) whereClause.period = normalizeTerm(period);
        if (search) {
            whereClause[Op.or] = [
                { student_name: { [Op.iLike]: `%${search}%` } },
                { student_id: { [Op.iLike]: `%${search}%` } }
            ];
        }

        const offset = (page - 1) * limit;
        const { count, rows } = await PgSpecializationMinorShortfall.findAndCountAll({
            where: whereClause,
            order: [['student_name', 'ASC']],
            limit: parseInt(limit, 10),
            offset: parseInt(offset, 10)
        });

        res.status(200).json({ total: count, data: rows });
    } catch (error) {
        console.error('[PG Spec Audit] Minor fetch error:', error);
        res.status(500).json({ message: "Failed to fetch Minor audit results." });
    }
};

exports.getValidAcademicYears = async (req, res) => {
    try {
        const { batch } = req.query;
        if (!batch) return res.status(400).json({ message: "Batch is required." });
        
        const years = await PgDegreeProgressAudit.findAll({
            attributes: [[sequelize.fn('DISTINCT', sequelize.col('academic_year')), 'academic_year']],
            where: { class_year: batch },
            order: [['academic_year', 'ASC']],
            raw: true
        });

        res.status(200).json(years.map(y => y.academic_year));
    } catch (error) {
        res.status(500).json({ message: "Failed to fetch academic years." });
    }
};

exports.getValidPeriods = async (req, res) => {
    try {
        const { batch, academicYear } = req.query;
        if (!batch || !academicYear) return res.status(400).json({ message: "Batch and Academic Year are required." });

        const periods = await PgDegreeProgressAudit.findAll({
            attributes: [[sequelize.fn('DISTINCT', sequelize.col('term')), 'period']],
            where: { class_year: batch, academic_year: academicYear },
            order: [['period', 'ASC']],
            raw: true
        });

        res.status(200).json(periods.filter(p => p.period).map(p => p.period));
    } catch (error) {
        res.status(500).json({ message: "Failed to fetch periods." });
    }
};
