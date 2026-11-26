// server/routes/experientialLearningAuditingRoutes.js
const express = require('express');
const router = express.Router();
const experientialLearningAuditingController = require('../controllers/experientialLearningAuditingController');
const { validateToken } = require('../../../middleware/auth');

// Routes for Experiential Learning auditing
router.get('/batches/unique', validateToken, experientialLearningAuditingController.getUniqueBatches);
router.get('/academic-years', validateToken, experientialLearningAuditingController.getValidAcademicYears);
router.get('/periods', validateToken, experientialLearningAuditingController.getValidPeriods);
router.post('/audit', validateToken, experientialLearningAuditingController.triggerExperientialLearningAudit);
router.get('/flagged', validateToken, experientialLearningAuditingController.getFlaggedStudents);
router.get('/audit-Result', validateToken, experientialLearningAuditingController.getAuditData);

module.exports = router;