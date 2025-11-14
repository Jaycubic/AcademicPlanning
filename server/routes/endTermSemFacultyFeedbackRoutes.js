const express = require('express');
const router = express.Router();
const endTermSemFacultyFeedbackController = require('../controllers/endTermSemFacultyFeedbackController');
const { validateToken } = require('../middleware/auth');

// End Term Sem Faculty Feedback management routes
router.get('/', validateToken, endTermSemFacultyFeedbackController.getAllEndTermSemFacultyFeedback);
router.get('/unique', validateToken, endTermSemFacultyFeedbackController.getUnique);
router.post('/', validateToken, endTermSemFacultyFeedbackController.createEndTermSemFacultyFeedback);
router.get('/:id', validateToken, endTermSemFacultyFeedbackController.getEndTermSemFacultyFeedbackById);
router.put('/:id', validateToken, endTermSemFacultyFeedbackController.updateEndTermSemFacultyFeedback);
router.delete('/:id', validateToken, endTermSemFacultyFeedbackController.deleteEndTermSemFacultyFeedback);
router.post('/import', validateToken, endTermSemFacultyFeedbackController.importFromSheet);

module.exports = router;