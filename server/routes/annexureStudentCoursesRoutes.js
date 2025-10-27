// server/routes/annexureStudentCoursesRoutes.js
const express = require('express');
const router = express.Router();
const annexureStudentCoursesController = require('../controllers/annexureStudentCoursesController');
const { validateToken } = require('../middleware/auth');

// AnnexureStudentCourses management routes
router.get('/', validateToken, annexureStudentCoursesController.getAllAnnexureStudentCourses);
router.get('/unique', validateToken, annexureStudentCoursesController.getUnique);
router.get('/unique-academic-years', validateToken, annexureStudentCoursesController.getUniqueAcademicYears);
router.get('/criteria', validateToken, annexureStudentCoursesController.getCriteria);
router.put('/criteria/:id', validateToken, annexureStudentCoursesController.updateCriteria);
router.post('/', validateToken, annexureStudentCoursesController.createAnnexureStudentCourse);
router.get('/:id', validateToken, annexureStudentCoursesController.getAnnexureStudentCourseById);
router.put('/:id', validateToken, annexureStudentCoursesController.updateAnnexureStudentCourse);
router.delete('/:id', validateToken, annexureStudentCoursesController.deleteAnnexureStudentCourse);
router.post('/populate', validateToken, annexureStudentCoursesController.populate);
router.get('/populate/:jobId', validateToken, annexureStudentCoursesController.getJobStatus);

module.exports = router;