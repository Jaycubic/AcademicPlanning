// server/routes/courseAreaMasterRoutes.js
const express = require('express');
const router = express.Router();
const courseAreaMasterController = require('../controllers/courseAreaMasterController');
const { validateToken } = require('../../../middleware/auth');

// Course Area Master management routes
router.get('/', validateToken, courseAreaMasterController.getAllCourseAreaMaster);
router.get('/unique', validateToken, courseAreaMasterController.getUnique);
router.post('/', validateToken, courseAreaMasterController.createCourseAreaMaster);
router.get('/:id', validateToken, courseAreaMasterController.getCourseAreaMasterById);
router.put('/:id', validateToken, courseAreaMasterController.updateCourseAreaMaster);
router.delete('/:id', validateToken, courseAreaMasterController.deleteCourseAreaMaster);
router.post('/import', validateToken, courseAreaMasterController.importFromSheet);

module.exports = router;