// server/routes/planningGenerationRoutes.js
'use strict';

const express = require('express');
const router = express.Router();
const { validateToken, requireAdmin } = require('../../../middleware/auth');
const { attachScope } = require('../../../middleware/planningScope');
const generationController = require('../controllers/planning/generationController');

// All generation routes require token authentication, scope attachment, and admin privileges
router.use(validateToken);
router.use(attachScope);

/**
 * Direct planning generation endpoint
 * POST /api/planning/cycles/:id/generate
 */
router.post(
  '/cycles/:id/generate',
  requireAdmin,
  generationController.generate
);

/**
 * Lightweight preflight generation-readiness check
 * GET /api/planning/cycles/:id/generation-readiness
 */
router.get(
  '/cycles/:id/generation-readiness',
  requireAdmin,
  generationController.getGenerationReadiness
);

module.exports = router;
