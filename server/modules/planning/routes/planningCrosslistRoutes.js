// server/routes/planningCrosslistRoutes.js
'use strict';

const express = require('express');
const router = express.Router();
const { validateToken, requireAdmin } = require('../../../middleware/auth');
const crosslistController = require('../controllers/planning/crosslistController');

// Cross-Listing stage routes
router.get('/cycles/:id/crosslist/rules', validateToken, crosslistController.listRules);
router.post('/cycles/:id/crosslist/rules', validateToken, requireAdmin, crosslistController.createRule);
router.patch('/cycles/:id/crosslist/rules/:ruleId', validateToken, requireAdmin, crosslistController.updateRule);
router.post('/cycles/:id/crosslist/rules/bulk-status', validateToken, requireAdmin, crosslistController.bulkSetStatus);
router.post('/cycles/:id/crosslist/snapshot', validateToken, requireAdmin, crosslistController.snapshot);
router.post('/cycles/:id/crosslist/pull-master', validateToken, requireAdmin, crosslistController.pullMaster);
router.post('/cycles/:id/crosslist/impact', validateToken, crosslistController.impact);

module.exports = router;
