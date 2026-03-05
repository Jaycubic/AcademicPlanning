// server/workers/duplicateCourseWorker.js
const { parentPort, workerData } = require('worker_threads');
const { Op } = require('sequelize');

// Must require DB connection and initialize models for the worker thread context
const sequelize = require('../config/connection');
const DegreeProgressAudit = require('../models/DegreeProgressAudit');
const OthersShortfall = require('../models/OthersShortfall');

async function runDuplicateAudit() {
    try {
        const { batch, academicYear, semester } = workerData;
        console.log(`[DuplicateCourseWorker] Starting audit for batch ${batch}`);

        // Fetch records specifically needed for duplicate tracking (minimal columns to reduce memory overhead)
        const allStudentRecords = await DegreeProgressAudit.findAll({
            where: {
                class_year: batch,
                enrollment_status: { [Op.notIn]: ['Withdrawn', 'Inactive'] },
            },
            attributes: ['student_id', 'student_name', 'major', 'minor', 'course_code', 'grade', 'admission_date'],
            raw: true,
        });

        const studentMap = {};
        const cleanStr = (val) => {
            if (!val) return '';
            return val.toString().replace(/Undeclared Major/gi, '').replace(/Undeclared Minor/gi, '').replace(/[\r\n]+/g, ' ').trim();
        };

        allStudentRecords.forEach(r => {
            const courseCodeUpper = r.course_code ? r.course_code.toUpperCase() : '';
            if (!courseCodeUpper) return;

            if (!studentMap[r.student_id]) {
                studentMap[r.student_id] = {
                    student_name: r.student_name,
                    major: cleanStr(r.major),
                    minor: cleanStr(r.minor),
                    allAttempts: {}
                };
            }

            if (!studentMap[r.student_id].allAttempts[courseCodeUpper]) {
                studentMap[r.student_id].allAttempts[courseCodeUpper] = [];
            }

            let attemptStr = courseCodeUpper;
            if (r.grade) attemptStr += ` (${r.grade})`;
            
            studentMap[r.student_id].allAttempts[courseCodeUpper].push({
                str: attemptStr,
                admission_date: r.admission_date
            });
        });

        let flaggedCount = 0;
        const results = [];

        // Evaluate Duplicates
        for (const [studentId, data] of Object.entries(studentMap)) {
            let studentShortfalls = [];

            for (const [courseCode, attempts] of Object.entries(data.allAttempts)) {
                if (attempts.length > 1) {
                    const uniqueAdmissionDates = new Set(attempts.map(a => a.admission_date));
                    
                    // IF admission dates are different, it's a true repeat. Flag it.
                    if (uniqueAdmissionDates.size > 1) {
                        const attemptStrings = attempts.map(a => a.str);
                        studentShortfalls.push(`Duplicate attempt: ${attemptStrings.join(', ')}`);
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

        console.log(`[DuplicateCourseWorker] Completed. Flagged: ${flaggedCount}`);
        parentPort.postMessage({ success: true, flaggedCount, results });
    } catch (error) {
        parentPort.postMessage({ success: false, error: error.message });
    }
}

// Execute logic when worker spawns
runDuplicateAudit();
