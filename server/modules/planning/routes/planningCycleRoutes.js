// server/routes/planningCycleRoutes.js
'use strict';

const express = require('express');
const router = express.Router();
const { validateToken, requireAdmin } = require('../../../middleware/auth');

const cycleController = require('../controllers/planning/cycleController');
const policyController = require('../controllers/planning/policyController');
const ruleController = require('../controllers/planning/ruleController');
const ownerController = require('../controllers/planning/ownerController');

// ============================================================================
// WARNING: Route order matters in Express.
// Literal paths (e.g. /cycles, /course-owners/bulk, /section-id-rules)
// MUST be registered BEFORE parameterized paths like /cycles/:id or /course-owners/:courseCode.
// ============================================================================

// --- Section ID Rules ---
router.get('/section-id-rules', validateToken, ruleController.getRules);
router.put('/section-id-rules', validateToken, requireAdmin, ruleController.replaceRules);

// --- Course Owners ---
router.get('/course-owners', validateToken, ownerController.listOwners);
router.post('/course-owners/bulk', validateToken, requireAdmin, ownerController.bulkUpsertOwners);
router.put('/course-owners/:courseCode', validateToken, requireAdmin, ownerController.upsertOwner);
router.delete('/course-owners/:courseCode', validateToken, requireAdmin, ownerController.deleteOwner);

// --- Cycle Policies (scoped under /cycles/:id/policies) ---
router.get('/cycles/:id/policies', validateToken, policyController.getPolicies);
router.put('/cycles/:id/policies', validateToken, requireAdmin, policyController.replacePolicies);

// --- Cycle Transition ---
router.post('/cycles/:id/transition', validateToken, requireAdmin, cycleController.transitionCycle);

// --- Cycles Collection & Item ---
router.get('/cycles', validateToken, cycleController.listCycles);
router.post('/cycles', validateToken, requireAdmin, cycleController.createCycle);
router.get('/cycles/:id', validateToken, cycleController.getCycle);
router.patch('/cycles/:id', validateToken, requireAdmin, cycleController.updateCycle);
router.delete('/cycles/:id', validateToken, requireAdmin, cycleController.deleteCycle);

module.exports = router;
