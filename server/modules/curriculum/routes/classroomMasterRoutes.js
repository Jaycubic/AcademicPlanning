// server/routes/classroomMasterRoutes.js
const express = require('express');
const router = express.Router();
const classroomMasterController = require('../controllers/classroomMasterController');
const { validateToken } = require('../../../middleware/auth');

// Classroom Master management routes
router.get('/', validateToken, classroomMasterController.getAllClassroomMaster);
router.get('/unique', validateToken, classroomMasterController.getUnique);
router.post('/', validateToken, classroomMasterController.createClassroomMaster);
router.get('/:id', validateToken, classroomMasterController.getClassroomMasterById);
router.put('/:id', validateToken, classroomMasterController.updateClassroomMaster);
router.delete('/:id', validateToken, classroomMasterController.deleteClassroomMaster);
router.post('/import', validateToken, classroomMasterController.importFromSheet);

module.exports = router;