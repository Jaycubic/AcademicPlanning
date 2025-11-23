// server/routes/sportsStudentScheduleAndDateRoutes.js
const express = require('express');
const router = express.Router();
const sportsStudentScheduleAndDateController = require('../controllers/sportsStudentScheduleAndDateController');
const { validateToken } = require('../middleware/auth');

// Sports Student Schedule and Date management routes
router.get('/', validateToken, sportsStudentScheduleAndDateController.getAllSportsStudentScheduleAndDate);
router.get('/unique', validateToken, sportsStudentScheduleAndDateController.getUnique);

module.exports = router;