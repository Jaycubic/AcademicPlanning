// server/routes/endTermSemFacultyFeedbackRoutes.js
const express = require('express');
const router  = express.Router();
const endTermSemFacultyFeedbackController = require('../controllers/endTermSemFacultyFeedbackController');
const commentAnalysisController           = require('../controllers/commentAnalysisController');
const { validateToken } = require('../../../middleware/auth');

// ── End Term Sem Faculty Feedback ──────────────────────────────────────────────
router.get('/',       validateToken, endTermSemFacultyFeedbackController.getAllEndTermSemFacultyFeedback);
router.get('/unique', validateToken, endTermSemFacultyFeedbackController.getUnique);

// Per-faculty dashboard routes (must be BEFORE /:id)
router.get('/my-feedback',        validateToken, endTermSemFacultyFeedbackController.getFeedbackForSelf);
router.get('/filter-values',      validateToken, endTermSemFacultyFeedbackController.getFilterValues);
router.get('/admin/faculty-list', validateToken, endTermSemFacultyFeedbackController.getFacultyList);
router.get('/admin',              validateToken, endTermSemFacultyFeedbackController.getFeedbackForFacultyAdmin);

router.post('/',       validateToken, endTermSemFacultyFeedbackController.createEndTermSemFacultyFeedback);
router.get('/:id',    validateToken, endTermSemFacultyFeedbackController.getEndTermSemFacultyFeedbackById);
router.put('/:id',    validateToken, endTermSemFacultyFeedbackController.updateEndTermSemFacultyFeedback);
router.delete('/:id', validateToken, endTermSemFacultyFeedbackController.deleteEndTermSemFacultyFeedback);
router.post('/import', validateToken, endTermSemFacultyFeedbackController.importFromSheet);
router.get('/import/job/:id/status', validateToken, require('../controllers/importEndTermSemFacultyFeedbackController').getImportJobStatus);
// ── Sentiment analysis (comment-analysis sub-routes) ──────────────────────────
// Mounted here so they share the same auth middleware already applied above.
// Alternatively mount these at /api/comment-analysis in app.js using
// the standalone commentAnalysisRoutes.js file.
router.post('/sentiment/run',    validateToken, commentAnalysisController.run);
router.post('/sentiment/rerun',  validateToken, commentAnalysisController.rerun);
router.get('/sentiment/status',  validateToken, commentAnalysisController.status);
router.get('/sentiment/stats',   validateToken, commentAnalysisController.stats);
router.get('/sentiment/by-feedback/:feedbackId', validateToken, commentAnalysisController.byFeedback);

module.exports = router;