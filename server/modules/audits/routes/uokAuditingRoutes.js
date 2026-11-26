// server/routes/uokAuditingRoutes.js
const express = require('express');
const router = express.Router();
const uokAuditingController = require('../controllers/uokAuditingController');
const { validateToken } = require('../../../middleware/auth');  // Assume auth middleware exists

// Routes for UoK auditing
router.get('/batches/unique', validateToken, uokAuditingController.getUniqueBatches);
router.get('/academic-years', validateToken, uokAuditingController.getValidAcademicYears);
router.get('/periods', validateToken, uokAuditingController.getValidPeriods);
router.post('/audit', validateToken, uokAuditingController.triggerUokAudit);
// Retrieve audit data (static list + stats)
router.get('/audit-Result', validateToken, uokAuditingController.getAuditData);

module.exports = router;