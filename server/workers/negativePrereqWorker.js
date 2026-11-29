// server/workers/negativePrereqWorker.js
const { parentPort, workerData } = require('worker_threads');
const { Op } = require('sequelize');

// Database dependencies
const sequelize = require('../config/connection');
const DegreeProgressAudit = require('../models/DegreeProgressAudit');
const OthersShortfall = require('../models/OthersShortfall');
const NegativePrerequisite = require('../models/NegativePrerequisite');
const { findNegativeClashes, batchMatches } = require('../utils/negativeRuleScope');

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

        // Strict batch + scope: only this batch's rules, each applied only to students whose major/minor it names
        // (major-only -> every student of the major, minor-only -> every student of the minor, both -> both,
        // neither -> invalid, applies to nobody). Every rule is kept; none overwrites another for the same course.
        const negativeRules = negativeRuleRecords.filter(r => batchMatches(r.batch, batch));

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
            for (const clashName of findNegativeClashes(data.courses, negativeRules, data.major, data.minor)) {
                studentShortfalls.push(`Negative Prerequisite Violation: Completed both ${clashName}`);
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
