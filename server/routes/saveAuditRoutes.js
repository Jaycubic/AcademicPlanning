const express = require('express');
const router = express.Router();
const saveAuditController = require('../controllers/saveAuditController');

router.post('/save', saveAuditController.saveSnapshot);
router.get('/snapshots', saveAuditController.getAllSnapshots);

module.exports = router;
