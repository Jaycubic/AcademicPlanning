// server/routes/sportsAuditingRoutes.js
const express = require('express');
const router = express.Router();
const sportsAuditingController = require('../controllers/sportsAuditingController');
const { validateToken } = require('../../../middleware/auth');  // Assume auth middleware exists

// Routes for Sports auditing
// Reuse /batches/unique, /academic-years, /periods from previous (e.g., uok or cgpa)
router.post('/audit', validateToken, sportsAuditingController.triggerSportsAudit);
router.get('/audit-Result', validateToken, sportsAuditingController.getAuditData);

module.exports = router;