// server/routes/specializationAuditingRoutes.js
const express = require('express');
const router = express.Router();
const specializationAuditingController = require('../controllers/specializationAuditingController');
const { validateToken } = require('../../../middleware/auth');

// Routes for Specialization auditing
router.get('/batches/unique', validateToken, specializationAuditingController.getUniqueBatches);
router.get('/academic-years', validateToken, specializationAuditingController.getValidAcademicYears);
router.get('/periods', validateToken, specializationAuditingController.getValidPeriods);
router.post('/audit', validateToken, specializationAuditingController.triggerSpecializationAudit);
router.get('/flagged/:type', validateToken, specializationAuditingController.getFlaggedStudents);  // /flagged/major or /flagged/minor
router.get('/audit-Result', validateToken, specializationAuditingController.getAuditData);

module.exports = router;