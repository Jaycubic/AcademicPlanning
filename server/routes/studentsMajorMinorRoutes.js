// server/routes/studentsMajorMinorRoutes.js
const express = require('express');
const router = express.Router();
const studentsMajorMinorController = require('../controllers/studentsMajorMinorController');
const { validateToken, requireAdmin } = require('../middleware/auth');

// Students management routes
router.get('/', validateToken, requireAdmin, studentsMajorMinorController.getAllStudents);
router.get('/unique', validateToken, requireAdmin, studentsMajorMinorController.getUnique);
router.post('/', validateToken, requireAdmin, studentsMajorMinorController.createStudent);
router.get('/:id', validateToken, requireAdmin, studentsMajorMinorController.getStudentById);
router.put('/:id', validateToken, requireAdmin, studentsMajorMinorController.updateStudent);
router.delete('/:id', validateToken, requireAdmin, studentsMajorMinorController.deleteStudent);
router.post('/import', validateToken, requireAdmin, studentsMajorMinorController.importFromSheet);

module.exports = router;