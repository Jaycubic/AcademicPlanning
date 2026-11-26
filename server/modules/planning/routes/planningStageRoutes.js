// server/routes/planningStageRoutes.js
'use strict';

const express = require('express');
const router = express.Router();
const { validateToken, requireAdmin } = require('../../../middleware/auth');
const { attachScope } = require('../../../middleware/planningScope');
const stageController = require('../controllers/planning/stageController');

// Cycle stage state and lifecycle routes
router.use(validateToken, attachScope);
router.get('/cycles/:id/stages', stageController.getStages);
router.post('/cycles/:id/stages/:key/start', requireAdmin, stageController.startStage);
router.post('/cycles/:id/stages/:key/complete', requireAdmin, stageController.completeStage);
router.post('/cycles/:id/stages/:key/reopen', requireAdmin, stageController.reopenStage);
router.get('/cycles/:id/stages/:key/export', stageController.exportStage);

module.exports = router;
