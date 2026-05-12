const express = require('express');
const router = express.Router();
const exportController = require('../controllers/exportController');

// Changed to POST so we can pass cohort context (fourthYearIds, cohortMode) in the request body
router.post('/audit-excel', exportController.exportAuditToExcel);

module.exports = router;
