// server/routes/pgCgpaAuditingRoutes.js
const express = require('express');
const router = express.Router();
const pgCgpaAuditingController = require('../controllers/pgCgpaAuditingController');
const { validateToken } = require('../../../middleware/auth');

// Routes for PG CGPA auditing
router.get('/batches/unique', validateToken, pgCgpaAuditingController.getUniqueBatches);
router.get('/academic-years', validateToken, pgCgpaAuditingController.getValidAcademicYears);
router.get('/periods', validateToken, pgCgpaAuditingController.getValidPeriods);
router.post('/audit', validateToken, pgCgpaAuditingController.triggerCgpaAudit);
router.get('/audit-Result', validateToken, pgCgpaAuditingController.getAuditData);

module.exports = router;
