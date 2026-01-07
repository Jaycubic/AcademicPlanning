const sequelize = require('../config/connection');
const sportsAttendanceController = require('../controllers/sportsAttendanceController');
const SportsRegisteredStudents = require('../models/SportsRegisteredStudents');
const SportsAttendance = require('../models/SportsAttendance');
const redis = require('redis');

// Mock RedisClient since controller needs it?
// The controller creates its own client. We unfortunately can't mock it easily without rewiring.
// However, the controller methods are checking `redisClient` for cache. 
// If we run this script as standalone, it will try to use the controller's redis client which connects on file load.
// We just need to wait for it or ensure env is set.

async function runDebug() {
    const STU_NUM = 'DEBUG_SPLIT';

    // Scenarios
    // 1. Sport A: Dropped on Jan 05
    // 2. Sport B: Enrolled on Jan 05 (Switched)

    console.log('--- Setup Data ---');
    await sequelize.authenticate();

    // Cleanup
    await SportsRegisteredStudents.destroy({ where: { stu_num: STU_NUM } });
    await SportsAttendance.destroy({ where: { stu_num: STU_NUM } });

    // Create Records
    await SportsRegisteredStudents.create({
        stu_num: STU_NUM,
        student_name: 'Split Student',
        sports_course: 'CODE-SEC-2026-SportA',
        coach_name: 'Coach A',
        term: 3,
        add_drop_date: '05-01-2026 - DROPPED'
    });

    await SportsRegisteredStudents.create({
        stu_num: STU_NUM,
        student_name: 'Split Student',
        sports_course: 'CODE-SEC-2026-SportB',
        coach_name: 'Coach B',
        term: 3,
        add_drop_date: '05-01-2026 - ENROLLED'
    });

    // Add some attendance for Old Sport (Before Drop)
    await SportsAttendance.create({
        stu_num: STU_NUM,
        student_name: 'Split Student',
        sports_course: 'CODE-SEC-2026-SportA',
        punchdate: '02-01-2026',
        punchtime: '10:00:00',
        weekday: 'Fri',
        attendance: 'P',
        term: 3
    });

    // Add some attendance for New Sport (After Enroll)
    await SportsAttendance.create({
        stu_num: STU_NUM,
        student_name: 'Split Student',
        sports_course: 'CODE-SEC-2026-SportB',
        punchdate: '07-01-2026',
        punchtime: '10:00:00',
        weekday: 'Wed',
        attendance: 'P',
        term: 3
    });

    console.log('--- Calling Controller ---');

    // We mock req/res
    const req = { params: { stu_num: STU_NUM } };
    const res = {
        json: (data) => {
            console.log('JSON RESPONSE RECEIVED');
            console.log(JSON.stringify(data, null, 2));
        },
        status: (code) => ({
            json: (d) => console.log(`Error ${code}:`, d)
        })
    };

    // Note: getStudentDetails uses redis. 
    // If redis fails, it might error out or log.
    // We assume local redis is running as per `redisClient.connect()` in controller.

    // We need to wait a bit for Redis connection in controller to likely establish if we require it.
    // But `getStudentDetails` is async.

    try {
        await sportsAttendanceController.getStudentDetails(req, res);
    } catch (e) {
        console.error(e);
    }

    // Force exit after a delay
    setTimeout(() => process.exit(0), 2000);
}

runDebug();
