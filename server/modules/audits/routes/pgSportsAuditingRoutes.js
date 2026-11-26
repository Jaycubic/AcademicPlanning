// server/routes/pgSportsAuditingRoutes.js
const express = require('express');
const router = express.Router();
const pgSportsAuditingController = require('../controllers/pgSportsAuditingController');
const { validateToken } = require('../../../middleware/auth');

// Routes for PG Sports auditing
router.get('/batches/unique', validateToken, pgSportsAuditingController.getUniqueBatches);
router.get('/academic-years', validateToken, pgSportsAuditingController.getValidAcademicYears);
router.get('/periods', validateToken, pgSportsAuditingController.getValidPeriods);
router.post('/audit', validateToken, pgSportsAuditingController.triggerSportsAudit);
router.get('/audit-Result', validateToken, pgSportsAuditingController.getAuditData);

module.exports = router;
