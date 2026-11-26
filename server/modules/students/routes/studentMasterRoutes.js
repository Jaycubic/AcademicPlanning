// server/routes/studentMasterRoutes.js
const express = require('express');
const router = express.Router();
const studentMasterController = require('../controllers/studentMasterController');
const { validateToken } = require('../../../middleware/auth');
// Student Master management routes
router.get('/', validateToken, studentMasterController.getAllStudentMaster);
router.get('/unique', validateToken, studentMasterController.getUnique);
router.post('/', validateToken, studentMasterController.createStudentMaster);
router.get('/:id', validateToken, studentMasterController.getStudentMasterById);
router.put('/:id', validateToken, studentMasterController.updateStudentMaster);
router.delete('/:id', validateToken, studentMasterController.deleteStudentMaster);
router.post('/import', validateToken, studentMasterController.importFromSheet);
module.exports = router;