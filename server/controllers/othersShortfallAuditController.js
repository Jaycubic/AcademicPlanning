// server/controllers/othersShortfallAuditController.js

const { Op, fn, col } = require('sequelize');
const sequelize = require('../config/connection');
const DegreeProgressAudit = require('../models/DegreeProgressAudit');
const BatchAcademicYears = require('../models/BatchAcademicYears');
const SpecilizationCoursesPrereq = require('../models/SpecilizationCoursesPrereq');
const OthersShortfall = require('../models/OthersShortfall');

// Helper to evaluate prerequisite strings intelligently
function evaluatePrereqString(prereqStr, studentCourses, studentCourseLetters) {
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
            // In DegreeProgressAudit: 'Pass', 'Fail', or null (Enrolled)
            // Precedence: Pass > Enrolled > Fail.
            if (gradeStatus === 'Pass' || gradeStatus === null || gradeStatus === '') {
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
            const { batch, academicYear, semester } = req.body;
            if (!batch || !academicYear || !semester) {
                return res.status(400).json({ message: 'Batch, academicYear, and semester required for audit' });
            }

            // Clean up old records for this batch/year/semester before re-calculating
            await OthersShortfall.destroy({
                where: { batch, academic_year: academicYear, semester }
            });

            // 1. Differentiate Year 1 vs Year 2+ using BatchAcademicYears
            const batchInfo = await BatchAcademicYears.findOne({ where: { batch } });
            if (!batchInfo) return res.status(404).json({ message: 'Batch not found in BatchAcademicYears' });

            const validAcademicYears = batchInfo.valid_academic_years;
            const currentYearIndex = validAcademicYears.indexOf(academicYear);
            
            // Flag if Year 1. We skip prereqs for Year 1, but still run Duplicate Course checks.
            const isFirstYear = currentYearIndex === 0;

            // 2. Fetch all student records for the batch to build historical profile
            const allStudentRecords = await DegreeProgressAudit.findAll({
                where: {
                    class_year: batch,
                    enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] },
                },
                attributes: ['student_id', 'student_name', 'major', 'minor', 'course_code', 'grade_result', 'grade', 'pe_group_name'],
                raw: true,
            });

            // 3. Build Student Maps
            const studentMap = {};
            const cleanStr = (val) => {
                if (!val) return '';
                return val.toString().replace(/Undeclared Major/gi, '').replace(/Undeclared Minor/gi, '').replace(/[\r\n]+/g, ' ').trim();
            };

            allStudentRecords.forEach(r => {
                if (!studentMap[r.student_id]) {
                    studentMap[r.student_id] = {
                        student_name: r.student_name,
                        major: cleanStr(r.major),
                        minor: cleanStr(r.minor),
                        courses: {}, // store grade_result by course_code
                        courseLetters: {}, // store grade (A, B, F) by course_code
                        allAttempts: {}, // track all repeated entries for duplicates
                        targetCoursesToAudit: new Set() // courses flagged as 'Specialization Courses'
                    };
                }

                // Track attempt for duplicates
                if (!studentMap[r.student_id].allAttempts[r.course_code]) {
                    studentMap[r.student_id].allAttempts[r.course_code] = [];
                }
                let attemptStr = r.course_code;
                if (r.grade) attemptStr += ` (${r.grade})`;
                studentMap[r.student_id].allAttempts[r.course_code].push(attemptStr);

                // Compile hierarchy: Pass > Enrolled (null) > Fail
                const currentGrade = studentMap[r.student_id].courses[r.course_code];
                const newGrade = r.grade_result;
                const isPass = (val) => typeof val === 'string' && val.trim().toLowerCase() === 'pass';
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
                    studentMap[r.student_id].courses[r.course_code] = newGrade;
                    studentMap[r.student_id].courseLetters[r.course_code] = r.grade;
                }

                // Flag target courses to audit
                if (r.pe_group_name && r.pe_group_name.trim() === 'Specialization Courses') {
                    studentMap[r.student_id].targetCoursesToAudit.add(r.course_code);
                }
            });

            // 4. Fetch the prereq rules for this batch
            const prereqRules = await SpecilizationCoursesPrereq.findAll({
                where: { batch },
                raw: true
            });

            // Map prereq rules by course_code
            const prereqMap = {};
            prereqRules.forEach(p => {
                if (p.course_code && p.pre_req_course_code) {
                    prereqMap[p.course_code.toUpperCase()] = p.pre_req_course_code;
                }
            });

            let flaggedCount = 0;
            const results = [];

            // 5. Evaluate each student
            for (const [studentId, data] of Object.entries(studentMap)) {
                let studentShortfalls = [];

                // A. Check for Duplicate Course Enrollments (Applies to all years)
                for (const [courseCode, attempts] of Object.entries(data.allAttempts)) {
                    if (attempts.length > 1) {
                        studentShortfalls.push(`Duplicate attempt: ${attempts.join(', ')}`);
                    }
                }

                // B. Prerequisite checks (Skips for Year 1)
                if (!isFirstYear) {
                    // For every course they took that was under "Specialization Courses"
                    for (const courseCode of data.targetCoursesToAudit) {
                        const reqString = prereqMap[courseCode.toUpperCase()];
                        if (!reqString) continue; // No prerequisite defined for this course in this batch

                        const missingLog = evaluatePrereqString(reqString, data.courses, data.courseLetters);

                        if (missingLog.length > 0) {
                            // Aggregate string for DB
                            studentShortfalls.push(`For ${courseCode}: [${missingLog.join(' | ')}]`);
                        }
                    }
                }

                if (studentShortfalls.length > 0) {
                    const detailString = studentShortfalls.join('\n');
                    
                    await OthersShortfall.create({
                        student_id: studentId,
                        student_name: data.student_name,
                        batch: batch,
                        academic_year: academicYear,
                        semester: semester,
                        major: data.major,
                        minor: data.minor,
                        shortfall_detail: detailString
                    });

                    flaggedCount++;
                    results.push({
                        studentId,
                        studentName: data.student_name,
                        shortfall_detail: detailString
                    });
                }
            }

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
