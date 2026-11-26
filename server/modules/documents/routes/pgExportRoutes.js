// server/routes/pgExportRoutes.js
const express = require('express');
const router = express.Router();
const pgExportController = require('../controllers/pgExportController');

router.get('/audit-excel', pgExportController.exportPgAuditToExcel);

module.exports = router;
