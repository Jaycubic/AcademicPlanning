// server/routes/sportsAttendanceRoutes.js
const express = require('express');
const router = express.Router();
const sportsAttendanceController = require('../controllers/sportsAttendanceController');
const loadSportsAttendanceController = require('../controllers/loadSportsAttendanceController');
const { validateToken } = require('../../../middleware/auth');

// Sports attendance management routes
router.get('/', validateToken, sportsAttendanceController.getAll);
router.get('/unique', validateToken, sportsAttendanceController.getUnique);
router.get('/export', validateToken, sportsAttendanceController.exportSportsAttendance);
router.get('/rebuild-status', validateToken, sportsAttendanceController.getRebuildStatus);
router.get('/export-consolidated', validateToken, sportsAttendanceController.exportConsolidatedSportsAttendance);
router.post('/override', validateToken, sportsAttendanceController.overrideAttendance);
router.get('/override-logs', validateToken, sportsAttendanceController.getOverrideLogs);
router.post('/grade-override', validateToken, sportsAttendanceController.overrideGrade);
router.get('/grade-override-logs', validateToken, sportsAttendanceController.getGradeOverrideLogs);
router.get('/student/:stu_num', validateToken, sportsAttendanceController.getStudentDetails);
router.get('/u-grade-students', validateToken, sportsAttendanceController.getUGradeStudents);
router.post('/special-exemption', validateToken, sportsAttendanceController.applySpecialExemption);
router.post('/special-exemption/import-google-sheet', validateToken, sportsAttendanceController.importSpecialExemptionsFromGoogleSheet);
router.post('/special-exemption/revert', validateToken, sportsAttendanceController.revertSpecialExemption);
router.get('/special-exemption-logs', validateToken, sportsAttendanceController.getSpecialExemptionLogs);

// Load Sports Attendance (Google Sheet offline/external courses)
router.post('/load-attendance/sync', validateToken, loadSportsAttendanceController.syncFromSheet);
router.get('/load-attendance', validateToken, loadSportsAttendanceController.getLoadedAttendance);
router.get('/load-attendance/courses', validateToken, loadSportsAttendanceController.getUniqueCourses);
router.delete('/load-attendance/:id', validateToken, loadSportsAttendanceController.deleteLoadedAttendance);

module.exports = router;