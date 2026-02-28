// server/routes/othersShortfallRoutes.js

const express = require('express');
const router = express.Router();
const othersShortfallAuditController = require('../controllers/othersShortfallAuditController');

// Define routes for Others Shortfall Auditing core
router.post('/trigger-audit', othersShortfallAuditController.triggerAudit);
router.get('/audit-data', othersShortfallAuditController.getAuditData);

module.exports = router;
