// server/routes/communicationDashboardRoutes.js
const express = require('express');
const router = express.Router();
const ctrl = require('../controllers/communicationDashboardController');
const { validateToken } = require('../../../middleware/auth');

// All communication routes require a valid session token
router.use(validateToken);

// Snapshot listing (reuses save-audit snapshots, but also exposed here for convenience)
router.get('/snapshots', ctrl.getSnapshots);

// Table data: accepts ?snapshotIds=id1,id2
router.get('/table-data', ctrl.getTableData);

// Student communication history
router.get('/history/:studentId', ctrl.getStudentHistory);

// Message type config
router.get('/message-types', ctrl.getMessageTypes);

// Send email & log it
router.post('/send', ctrl.sendEmail);

// Email sender configuration CRUD
router.get('/email-configs', ctrl.getEmailConfigs);
router.post('/email-configs', ctrl.createEmailConfig);
router.put('/email-configs/:id', ctrl.updateEmailConfig);
router.put('/email-configs/:id/set-default', ctrl.setDefaultConfig);
router.delete('/email-configs/:id', ctrl.deleteEmailConfig);
router.post('/email-configs/:id/test', ctrl.testEmailConfig);
router.get('/rust-health', ctrl.rustHealth);

// Full XLSX grid export (all columns, styled, uses ExcelJS)
router.get('/export', ctrl.exportCommGrid);

module.exports = router;
