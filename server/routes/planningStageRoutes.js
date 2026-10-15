// server/routes/planningStageRoutes.js
'use strict';

const express = require('express');
const router = express.Router();
const { validateToken, requireAdmin } = require('../middleware/auth');
const stageController = require('../controllers/planning/stageController');

// Cycle stage state and lifecycle routes
router.get('/cycles/:id/stages', validateToken, stageController.getStages);
router.post('/cycles/:id/stages/:key/start', validateToken, requireAdmin, stageController.startStage);
router.post('/cycles/:id/stages/:key/complete', validateToken, requireAdmin, stageController.completeStage);
router.post('/cycles/:id/stages/:key/reopen', validateToken, requireAdmin, stageController.reopenStage);
router.get('/cycles/:id/stages/:key/export', validateToken, stageController.exportStage);

module.exports = router;
