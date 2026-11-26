// server/routes/cgpaAuditingRoutes.js
const express = require('express');
const router = express.Router();
const cgpaAuditingController = require('../controllers/cgpaAuditingController');
const { validateToken } = require('../../../middleware/auth');  // Assume auth middleware exists

// Routes for CGPA auditing
// Note: For batches and academic years, can route to uok routes or duplicate
router.get('/periods', validateToken, cgpaAuditingController.getValidPeriods);
router.post('/audit', validateToken, cgpaAuditingController.triggerCgpaAudit);
router.get('/audit-Result', validateToken, cgpaAuditingController.getAuditData);

module.exports = router;