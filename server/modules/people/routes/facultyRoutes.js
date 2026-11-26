// server/routes/facultyRoutes.js
const express = require('express');
const router = express.Router();
const facultyController = require('../controllers/facultyController');
const { validateToken } = require('../../../middleware/auth');

// Faculty management routes
router.get('/', validateToken, facultyController.getAllFaculty);
router.get('/unique', validateToken, facultyController.getUnique);
router.get('/schools', validateToken, facultyController.getAllSchools);
router.get('/departments', validateToken, facultyController.getAllDepartments);
router.get('/areas', validateToken, facultyController.getAllAreas);
router.post('/', validateToken, facultyController.createFaculty);
router.get('/:id', validateToken, facultyController.getFacultyById);
router.put('/:id', validateToken, facultyController.updateFaculty);
router.delete('/:id', validateToken, facultyController.deleteFaculty);
router.post('/import', validateToken, facultyController.importFacultySheet);

module.exports = router;