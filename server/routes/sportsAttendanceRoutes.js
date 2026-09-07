// server/routes/sportsAttendanceRoutes.js
const express = require('express');
const router = express.Router();
const sportsAttendanceController = require('../controllers/sportsAttendanceController');
const { validateToken } = require('../middleware/auth');

// Sports attendance management routes
router.get('/', validateToken, sportsAttendanceController.getAll);
router.get('/unique', validateToken, sportsAttendanceController.getUnique);
router.get('/export', validateToken, sportsAttendanceController.exportSportsAttendance);
router.get('/rebuild-status', validateToken, sportsAttendanceController.getRebuildStatus);
router.get('/export-consolidated', validateToken, sportsAttendanceController.exportConsolidatedSportsAttendance);
router.post('/override', validateToken, sportsAttendanceController.overrideAttendance);
router.get('/override-logs', validateToken, sportsAttendanceController.getOverrideLogs);
router.get('/student/:stu_num', validateToken, sportsAttendanceController.getStudentDetails);

module.exports = router;