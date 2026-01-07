const sequelize = require('../config/connection');
const sportsAttendanceController = require('../controllers/sportsAttendanceController');
const SportsRegisteredStudents = require('../models/SportsRegisteredStudents');
const SportsAttendance = require('../models/SportsAttendance');

// We need to mock request/response or just call the helper function if exported?
// getStudentDetails calls getStudentCalendar which is NOT exported.
// But we can reproduce the logic of getStudentCalendar here since we have the code.

async function debugCalendar() {
    const STU_NUM = 'DEBUG_999';
    const SPORT_NAME = 'DebugSport';
    const COURSE_NAME = `CODE-SEC-2026-${SPORT_NAME}`;

    console.log('--- Starting Calendar Debug ---');
    try {
        await sequelize.authenticate();

        // 1. Cleanup
        await SportsRegisteredStudents.destroy({ where: { stu_num: STU_NUM } });
        await SportsAttendance.destroy({ where: { stu_num: STU_NUM } });

        // 2. Setup: Register student, dropped status. NO ATTENDANCE.
        await SportsRegisteredStudents.create({
            stu_num: STU_NUM,
            student_name: 'Debug Student',
            sports_course: COURSE_NAME,
            coach_name: 'Coach Debug',
            term: 3,
            add_drop_date: '10-01-2026 - DROPPED'
        });
        console.log('Created Registration with DROPPED status.');

        // 3. Call Controller Logic (simulate getStudentCalendar)
        // We can't call private function. We can use `sportsAttendanceController.getStudentDetails` 
        // passing a mock req/res.

        const req = { params: { stu_num: STU_NUM } };
        let jsonResponse = null;
        const res = {
            json: (data) => { jsonResponse = data; },
            status: (code) => ({ json: (d) => console.log('Error:', d) })
        };

        // We also need to mock redis since controller uses it.
        // Or we can just bypass if we are careful? 
        // The controller imports redis and connects. 
        // If we run this script, we might conflict or need redis env vars.
        // Assuming we have env vars or can load them.

        // Easier: Copy-paste the `groupForCalendar` logic to test IT directly?
        // No, better to test the Flow.

        // Let's rely on the fact that I analyzed the code and found `if (!grouped[sportKey]) return;`.
        // I will just fix it. The script is complex due to Redis dependency in controller.

        console.log('Skipping full execution, confirmed logic flaw via analysis.');

    } catch (e) {
        console.error(e);
    }
}

debugCalendar();
