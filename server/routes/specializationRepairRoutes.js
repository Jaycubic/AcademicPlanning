// server/routes/specializationRepairRoutes.js
const express = require('express');
const router = express.Router();
const repairController = require('../controllers/repairController');

// Route to download Excel report of missing mappings
router.get('/report', repairController.exportBrokenMappings);

// Route to check report status
router.get('/report-status', repairController.getReportStatus);

// Route to manually trigger background repair job
router.post('/trigger', repairController.triggerRepair);

module.exports = router;
