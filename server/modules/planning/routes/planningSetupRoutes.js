// server/routes/planningSetupRoutes.js
'use strict';

const express = require('express');
const router = express.Router();
const { validateToken, requireAdmin } = require('../../../middleware/auth');
const setupController = require('../controllers/planning/setupController');

// Workflow Stage 1: SETUP routes
router.get('/cycles/:id/setup', validateToken, setupController.getSetup);
router.put('/cycles/:id/setup', validateToken, requireAdmin, setupController.updateSetup);

module.exports = router;
