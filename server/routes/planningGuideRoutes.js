// server/routes/planningGuideRoutes.js
'use strict';

const express = require('express');
const router = express.Router();
const { validateToken, requireAdmin } = require('../middleware/auth');
const { attachScope } = require('../middleware/planningScope');
const guideController = require('../controllers/planning/guideController');

// All guide routes require authentication and planning scope
router.use(validateToken);
router.use(attachScope);

// Start-context (wizard & home)
router.get('/start-context', guideController.getStartContext);

// Guided cycle creation (admin)
router.post('/cycles/start', requireAdmin, guideController.startCycle);

// One-click pipeline run (admin)
router.post('/cycles/:id/pipeline/run', requireAdmin, guideController.runPipeline);

// Readiness checklist and next-step guidance (any planner, role-scoped)
router.get('/cycles/:id/readiness', guideController.getReadiness);

module.exports = router;
