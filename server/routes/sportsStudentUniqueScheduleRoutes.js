// server/routes/sportsStudentUniqueScheduleRoutes.js
const express = require('express');
const router = express.Router();
const sportsStudentUniqueScheduleController = require('../controllers/sportsStudentUniqueScheduleController');
const { validateToken } = require('../middleware/auth');

// Sports student unique schedule routes
router.get('/', validateToken, sportsStudentUniqueScheduleController.getAll);
router.get('/unique', validateToken, sportsStudentUniqueScheduleController.getUniqueSportsCourses);

module.exports = router;