// server/routes/sportsAttendanceRoutes.js
const express = require('express');
const router = express.Router();
const sportsAttendanceController = require('../controllers/sportsAttendanceController');
const { validateToken } = require('../middleware/auth');

// Dashboard and filter routes
router.get('/dashboard', validateToken, sportsAttendanceController.getDashboardData);
router.get('/filters', validateToken, sportsAttendanceController.getFilters);
router.get('/student/:stu_num', validateToken, sportsAttendanceController.getStudentDetails);

module.exports = router;