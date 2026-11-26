// server/routes/pgDegreeProgressAuditRoutes.js
const express = require('express');
const router = express.Router();
const pgDegreeProgressAuditController = require('../controllers/pgDegreeProgressAuditController');
const pgExcelImportController = require('../../documents/controllers/pgExcelImportController');
const { validateToken } = require('../../../middleware/auth');

// PG Audit Routes
router.get('/', validateToken, pgDegreeProgressAuditController.getAllPgDegreeProgressAudit);
router.get('/unique', validateToken, pgDegreeProgressAuditController.getUnique);
router.post('/import-sheet', validateToken, pgDegreeProgressAuditController.importFromSheet);
router.get('/import-status/:jobId', validateToken, pgDegreeProgressAuditController.getImportStatus);

// Local Import
router.post('/import-local', validateToken, pgExcelImportController.importExcel);

module.exports = router;
