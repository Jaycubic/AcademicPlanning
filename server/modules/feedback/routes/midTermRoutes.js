// server/routes/midTermRoutes.js
const express = require('express');
const router = express.Router();
const midTermSemFacultyFeedbackController = require('../controllers/midTermSemFacultyFeedbackController');
const { validateToken } = require('../../../middleware/auth');

// Mid Term Sem Faculty Feedback management routes
router.get('/', validateToken, midTermSemFacultyFeedbackController.getAllMidTermSemFacultyFeedback);
router.get('/unique', validateToken, midTermSemFacultyFeedbackController.getUnique);
router.post('/', validateToken, midTermSemFacultyFeedbackController.createMidTermSemFacultyFeedback);
router.get('/:id', validateToken, midTermSemFacultyFeedbackController.getMidTermSemFacultyFeedbackById);
router.put('/:id', validateToken, midTermSemFacultyFeedbackController.updateMidTermSemFacultyFeedback);
router.delete('/:id', validateToken, midTermSemFacultyFeedbackController.deleteMidTermSemFacultyFeedback);
router.post('/import', validateToken, midTermSemFacultyFeedbackController.importFromSheet);

module.exports = router;