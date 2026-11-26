// server/routes/annexureStudentCoursesRoutes.js
const express = require('express');
const router = express.Router();
const annexureStudentCoursesController = require('../controllers/annexureStudentCoursesController');
const annexureStudentCoursesStatsController = require('../controllers/annexureStudentCoursesStatsController');
const annexureStudentCoursesStudentsController = require('../controllers/annexureStudentCoursesStudentsController');
const { validateToken } = require('../../../middleware/auth');

// IMPORTANT: literal-path routes (stats, students, unique, criteria, ...)
// must be declared BEFORE the generic '/:id' routes below, or Express will
// match e.g. GET /students as GET /:id with id="students".

// AnnexureStudentCourses management routes
router.get('/', validateToken, annexureStudentCoursesController.getAllAnnexureStudentCourses);
router.get('/unique', validateToken, annexureStudentCoursesController.getUnique);
router.get('/unique-academic-years', validateToken, annexureStudentCoursesController.getUniqueAcademicYears);
router.get('/criteria', validateToken, annexureStudentCoursesController.getCriteria);
router.put('/criteria/:id', validateToken, annexureStudentCoursesController.updateCriteria);

// Dashboard statistics strip (department / class size / core credits / area / batch)
router.get('/stats', validateToken, annexureStudentCoursesStatsController.getStats);

// Unique-students grid (one row per student) + full per-student course detail
router.get('/students', validateToken, annexureStudentCoursesStudentsController.getStudentsSummary);
router.get('/students/:studentId/courses', validateToken, annexureStudentCoursesStudentsController.getStudentCourses);

router.post('/', validateToken, annexureStudentCoursesController.createAnnexureStudentCourse);
router.get('/:id', validateToken, annexureStudentCoursesController.getAnnexureStudentCourseById);
router.put('/:id', validateToken, annexureStudentCoursesController.updateAnnexureStudentCourse);
router.delete('/:id', validateToken, annexureStudentCoursesController.deleteAnnexureStudentCourse);
router.post('/populate', validateToken, annexureStudentCoursesController.populate);
router.get('/populate/:jobId', validateToken, annexureStudentCoursesController.getJobStatus);

module.exports = router;