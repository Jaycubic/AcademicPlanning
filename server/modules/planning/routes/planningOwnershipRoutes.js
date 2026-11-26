// server/routes/planningOwnershipRoutes.js
'use strict';

const express = require('express');
const router = express.Router();
const { validateToken, requireAdmin } = require('../../../middleware/auth');
const ownershipController = require('../controllers/planning/ownershipController');

// --- Master Aliases (Literal routes before parameterized) ---
router.get('/master-aliases', validateToken, ownershipController.listMasterAliases);
router.post('/master-aliases', validateToken, requireAdmin, ownershipController.createMasterAlias);
router.delete('/master-aliases/:id', validateToken, requireAdmin, ownershipController.deleteMasterAlias);

// --- Course Owner Overrides ---
router.put('/course-owners/:code', validateToken, requireAdmin, ownershipController.upsertOverride);
router.delete('/course-owners/:code', validateToken, requireAdmin, ownershipController.deleteOverride);

// --- Cycle Ownership Endpoints ---
router.get('/cycles/:id/ownership/summary', validateToken, ownershipController.getSummary);
router.get('/cycles/:id/ownership', validateToken, ownershipController.listOwnership);
router.post('/cycles/:id/ownership/apply', validateToken, requireAdmin, ownershipController.applyOwnership);

module.exports = router;
