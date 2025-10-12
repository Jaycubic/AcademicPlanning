// server/routes/studentsMajorMinorRoutes.js
const express = require('express');
const router = express.Router();
const studentsMajorMinorController = require('../controllers/studentsMajorMinorController');
const { validateToken } = require('../middleware/auth');

// Students management routes
router.get('/', validateToken, studentsMajorMinorController.getAllStudents);
router.get('/unique', validateToken, studentsMajorMinorController.getUnique);
router.post('/', validateToken, studentsMajorMinorController.createStudent);
router.get('/:id', validateToken, studentsMajorMinorController.getStudentById);
router.put('/:id', validateToken, studentsMajorMinorController.updateStudent);
router.delete('/:id', validateToken, studentsMajorMinorController.deleteStudent);
router.post('/import', validateToken,  studentsMajorMinorController.importFromSheet);

module.exports = router;