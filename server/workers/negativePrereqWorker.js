// server/workers/negativePrereqWorker.js
const { parentPort, workerData } = require('worker_threads');
const { Op } = require('sequelize');

// Database dependencies
const sequelize = require('../config/connection');
const DegreeProgressAudit = require('../models/DegreeProgressAudit');
const OthersShortfall = require('../models/OthersShortfall');
const NegativePrerequisite = require('../models/NegativePrerequisite');

async function runNegativePrereqAudit() {
    try {
        const { batch, academicYear, semester } = workerData;
        console.log(`[NegativePrereqWorker] Starting audit for batch ${batch}`);

        // 1. Fetch all Negative Prerequisites for the batch
        const negativeRuleRecords = await NegativePrerequisite.findAll({
            where: { batch },
            raw: true
        });

        if (negativeRuleRecords.length === 0) {
            console.log(`[NegativePrereqWorker] No negative prereq rules found for batch ${batch}`);
            return parentPort.postMessage({ success: true, flaggedCount: 0, results: [] });
        }

        const negativeMap = {}; // mapping: course_code -> array of conflicting courses
        negativeRuleRecords.forEach(r => {
            if (r.course_code && r.negative_prerequisites) {
                // handle comma or slash separated conflicts
                const conflicts = r.negative_prerequisites.toUpperCase().split(/[,/]/).map(c => c.trim()).filter(Boolean);
                negativeMap[r.course_code.toUpperCase()] = conflicts;
            }
        });

        // 2. Fetch student courses (only passed or enrolled)
        const allStudentRecords = await DegreeProgressAudit.findAll({
            where: {
                class_year: batch,
                enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] },
                // Optional optimization: exclude explicitly Failed courses if conflicts strictly matter for completion
            },
            attributes: ['student_id', 'student_name', 'major', 'minor', 'course_code', 'grade_result'],
            raw: true,
        });

        // 3. Build student context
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
                    courses: new Set() // stores successful course_codes
                };
            }

            const gradeResult = typeof r.grade_result === 'string' ? r.grade_result.trim().toLowerCase() : '';
            const isPass = gradeResult === 'pass';
            const isEnrolled = r.grade_result === null || r.grade_result === '';

            if (isPass || isEnrolled) {
                studentMap[r.student_id].courses.add(r.course_code.toUpperCase());
            }
        });

        let flaggedCount = 0;
        const results = [];

        // 4. Evaluate Negative conflicts
        for (const [studentId, data] of Object.entries(studentMap)) {
            let studentShortfalls = [];
            const courseArray = Array.from(data.courses);

            for (const course of courseArray) {
                const conflicts = negativeMap[course];
                if (conflicts) {
                    for (const conflictingCourse of conflicts) {
                        if (data.courses.has(conflictingCourse)) {
                            // Clash found
                            // to avoid duplicate mirroring logs (A matches B, B matches A), we can sort them
                            const clashName = [course, conflictingCourse].sort().join(' and ');
                            const clashMsg = `Negative Prerequisite Violation: Completed both ${clashName}`;
                            
                            if (!studentShortfalls.includes(clashMsg)) {
                                studentShortfalls.push(clashMsg);
                            }
                        }
                    }
                }
            }

            if (studentShortfalls.length > 0) {
                const detailString = studentShortfalls.join('\n');
                
                // Note: Writing directly here. Parallel threads means OthersShortfall might have rows spanning multiple.
                // It is appended securely.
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

        console.log(`[NegativePrereqWorker] Completed. Flagged: ${flaggedCount}`);
        parentPort.postMessage({ success: true, flaggedCount, results });
    } catch (error) {
        console.error(`[NegativePrereqWorker] Error: `, error);
        parentPort.postMessage({ success: false, error: error.message });
    }
}

// Execute logic when worker spawns
runNegativePrereqAudit();
