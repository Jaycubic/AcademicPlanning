const express = require('express');
const router = express.Router();
const midTermFacultyFeedbackController = require('../controllers/midTermFacultyFeedbackController');
const { validateToken } = require('../middleware/auth');

// Mid Term Faculty Feedback management routes
router.get('/', validateToken, midTermFacultyFeedbackController.getAllMidTermFacultyFeedback);
router.get('/unique', validateToken, midTermFacultyFeedbackController.getUnique);
router.post('/', validateToken, midTermFacultyFeedbackController.createMidTermFacultyFeedback);
router.get('/:id', validateToken, midTermFacultyFeedbackController.getMidTermFacultyFeedbackById);
router.put('/:id', validateToken, midTermFacultyFeedbackController.updateMidTermFacultyFeedback);
router.delete('/:id', validateToken, midTermFacultyFeedbackController.deleteMidTermFacultyFeedback);
router.post('/import', validateToken, midTermFacultyFeedbackController.importFromSheet);

module.exports = router;