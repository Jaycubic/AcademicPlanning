// server/routes/degreeProgressAuditRoutes.js
const express = require('express');
const router = express.Router();
const degreeProgressAuditController = require('../controllers/degreeProgressAuditController');
const { validateToken } = require('../../../middleware/auth');

// Degree Progress Audit routes (no create/update/delete)
router.get('/', validateToken, degreeProgressAuditController.getAllDegreeProgressAudit);
router.get('/unique', validateToken, degreeProgressAuditController.getUnique);
router.post('/import', validateToken, degreeProgressAuditController.importFromSheet);
router.get('/import-status/:jobId', validateToken, degreeProgressAuditController.getImportStatus);

module.exports = router;