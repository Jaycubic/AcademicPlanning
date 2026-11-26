// server/routes/sportsRegisteredStudentsRoutes.js
const express = require('express');
const router = express.Router();
const sportsRegisteredStudentsController = require('../controllers/sportsRegisteredStudentsController');
const { validateToken } = require('../../../middleware/auth');

// Sports registered students management routes
router.get('/', validateToken, sportsRegisteredStudentsController.getAllSportsRegisteredStudents);
router.get('/unique-courses', validateToken, sportsRegisteredStudentsController.getUniqueSportsCoursesWithCoaches);
router.post('/add-drop', validateToken, sportsRegisteredStudentsController.createAddDropRecord);
router.post('/', validateToken, sportsRegisteredStudentsController.createSportsRegisteredStudent);
router.get('/:id', validateToken, sportsRegisteredStudentsController.getSportsRegisteredStudentById);
router.put('/:id', validateToken, sportsRegisteredStudentsController.updateSportsRegisteredStudent);
router.post('/import', validateToken, sportsRegisteredStudentsController.importFromSheet);
router.post('/import-add-drop', validateToken, sportsRegisteredStudentsController.importAddDrop);
router.post('/import-schedule', validateToken, sportsRegisteredStudentsController.importScheduleFromSheet);
router.post('/import-rescheduled', validateToken, sportsRegisteredStudentsController.importRescheduledData);
router.delete('/:id', validateToken, sportsRegisteredStudentsController.deleteSportsRegisteredStudent);

module.exports = router;