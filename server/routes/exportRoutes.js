const express = require('express');
const router = express.Router();
const exportController = require('../controllers/exportController');

router.get('/audit-excel', exportController.exportAuditToExcel);

module.exports = router;
