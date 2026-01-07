const sequelize = require('../config/connection');
const SportsRegisteredStudents = require('../models/SportsRegisteredStudents');
const SportsAttendance = require('../models/SportsAttendance');
const redis = require('redis');
const { Op } = require('sequelize');

// Mock Redis to avoid connection issues in script if not needed or handle gracefully
// But controller uses it. We will copy logic or import controller?
// Import controller might be hard due to redis connection at top level.
// Let's copy the `getStudentCalendar` logic logic to be safe and standalone.

// --- COPIED LOGIC START ---
function parseDate(dateStr) {
    if (!dateStr) return null;
    const [d, m, y] = dateStr.split('-').map(Number);
    return new Date(y, m - 1, d);
}

function parseSportsCourse(courseStr) {
    if (!courseStr) return {};
    const parts = courseStr.split('-');
    return {
        course_code: parts[0] || '',
        section: parts[1] || '',
        academic_year: parts[2] || '',
        sport_name: parts[3] || '',
    };
}

function getCurrentISTDate() {
    return '07-01-2026'; // Mocking current date for consistent test
}

function groupForCalendar(attendances, enrollmentDates, dropDates, hasMultipleSports) {
    const currentDateStr = getCurrentISTDate();
    const currentDate = parseDate(currentDateStr);
    const grouped = {};

    attendances.forEach(att => {
        const parsed = parseSportsCourse(att.sports_course);
        const sportKey = parsed.sport_name;
        if (!grouped[sportKey]) {
            grouped[sportKey] = {
                title: sportKey,
                color: `hsl(0, 70%, 50%)`,
                dates: {},
            };
        }
        const dateKey = att.punchdate;
        const [day, month, year] = dateKey.split('-').map(Number);
        const attDate = new Date(year, month - 1, day);

        // Determine if this date should be included based on enrollment/drop logic
        let includeDate = true;
        if (hasMultipleSports && (enrollmentDates[sportKey] || dropDates[sportKey])) {
            const enrolledStr = enrollmentDates[sportKey];
            const droppedStr = dropDates[sportKey];
            let enrolledD = enrolledStr ? parseDate(enrolledStr) : null;
            let droppedD = droppedStr ? parseDate(droppedStr) : null;
            if (enrolledD && attDate < enrolledD) {
                includeDate = false;
            }
            if (droppedD && attDate > droppedD) {
                includeDate = false;
            }
        }
        if (!includeDate) return;

        grouped[sportKey].dates[dateKey] = {
            date: dateKey,
            attendance: att.attendance,
            // ... other fields simplified
        };
    });

    // Add or override dates for enrollment events
    // ... (Simplifying mostly for Drop verification)

    // Add or override dates for drop events
    Object.keys(dropDates).forEach(sportKey => {
        if (!grouped[sportKey]) return; // <--- CRITICAL CHECK
        const droppedStr = dropDates[sportKey];
        const [d, m, y] = droppedStr.split('-').map(Number);
        const drDate = new Date(y, m - 1, d);

        // ... logic checks ...

        const dateKey = droppedStr;
        grouped[sportKey].dates[dateKey] = {
            date: dateKey,
            attendance: 'DROPPED',
        };
    });

    return Object.values(grouped);
}
// --- COPIED LOGIC END ---

async function runDebug() {
    console.log('--- Debugging Calendar Output ---');

    // Data Setup
    const TEST_STU = 'D_TEST_01';

    // 1. Simluating DB Data
    // Sport A: Football. Registered Jan 1. Dropped Jan 5.
    // Sport B: Badminton. Registered Jan 5.

    const registrations = [
        { sports_course: 'Code-Sec-Year-Football', add_drop_date: '05-01-2026 - DROPPED' }, // Was enrolled before? Assuming Enrolled Jan 1 logic handled by implicit start? Or explicit '01-01-2026 - ENROLLED' then updated?
        // Wait, 'add_drop_date' stores the LATEST status only?
        // Code says: `reg.add_drop_date` string.
        // If it says "DROPPED", we only have Drop Date. Enrollment Date is missing?
        // `enrollmentDates[sportKey]` will be undefined if status is DROPPED.

        { sports_course: 'Code-Sec-Year-Badminton', add_drop_date: '05-01-2026 - ENROLLED' }
    ];

    // Attendance
    const attendances = [
        { sports_course: 'Code-Sec-Year-Football', punchdate: '02-01-2026', attendance: 'P' }, // Should be IN
        { sports_course: 'Code-Sec-Year-Football', punchdate: '06-01-2026', attendance: 'P' }, // Should be OUT (After Drop)
        { sports_course: 'Code-Sec-Year-Badminton', punchdate: '06-01-2026', attendance: 'P' }  // Should be IN
    ];

    // Logic Execution (mimicking getStudentCalendar)
    const uniqueSportNames = new Set();
    attendances.forEach(att => {
        const parsed = parseSportsCourse(att.sports_course);
        if (parsed.sport_name) uniqueSportNames.add(parsed.sport_name);
    });
    const hasMultipleSports = uniqueSportNames.size > 1; // Should be true

    console.log('Has Multiple Sports:', hasMultipleSports);

    const enrollmentDates = {};
    const dropDates = {};
    registrations.forEach(reg => {
        const parsed = parseSportsCourse(reg.sports_course);
        const sportKey = parsed.sport_name;
        if (reg.add_drop_date && reg.add_drop_date.trim()) {
            const [datePart, status] = reg.add_drop_date.split(' - ');
            if (status === 'ENROLLED') {
                enrollmentDates[sportKey] = datePart;
            } else if (status === 'DROPPED') {
                dropDates[sportKey] = datePart;
            }
        }
    });

    console.log('Enrollment Dates:', enrollmentDates);
    console.log('Drop Dates:', dropDates);

    const calendar = groupForCalendar(attendances, enrollmentDates, dropDates, hasMultipleSports);

    console.log('--- Generated Calendar JSON ---');
    console.log(JSON.stringify(calendar, null, 2));

    // Analysis
    const football = calendar.find(c => c.title === 'Football');
    if (football) {
        console.log('Football found in calendar.');
        const dates = Object.keys(football.dates);
        console.log('Football Dates:', dates);
        if (dates.length === 0) {
            console.error('FAIL: Football has no dates!');
        } else {
            if (football.dates['02-01-2026']) console.log('PASS: Jan 2 included');
            else console.error('FAIL: Jan 2 missing');

            if (!football.dates['06-01-2026']) console.log('PASS: Jan 6 excluded');
            else console.error('FAIL: Jan 6 included (should be dropped)');

            if (football.dates['05-01-2026'] && football.dates['05-01-2026'].attendance === 'DROPPED') console.log('PASS: Drop event present');
            else console.error('FAIL: Drop event missing');
        }
    } else {
        console.error('FAIL: Football NOT found in calendar.');
    }
}

runDebug();
