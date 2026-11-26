// server/routes/foundationCoreAuditingRoutes.js
const express = require('express');
const router = express.Router();
const foundationCoreAuditingController = require('../controllers/foundationCoreAuditingController');
const { validateToken } = require('../../../middleware/auth');

// Routes for Foundation Core auditing
router.get('/batches/unique', validateToken, foundationCoreAuditingController.getUniqueBatches);
router.get('/academic-years', validateToken, foundationCoreAuditingController.getValidAcademicYears);
router.get('/periods', validateToken, foundationCoreAuditingController.getValidPeriods);
router.post('/audit', validateToken, foundationCoreAuditingController.triggerFoundationCoreAudit);
router.get('/flagged', validateToken, foundationCoreAuditingController.getFlaggedStudents);
router.get('/audit-Result', validateToken, foundationCoreAuditingController.getAuditData);

module.exports = router;