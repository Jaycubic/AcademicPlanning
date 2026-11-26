// server/routes/planningGridRoutes.js
'use strict';

const express = require('express');
const router = express.Router();
const { validateToken } = require('../../../middleware/auth');
const { attachScope } = require('../../../middleware/planningScope');

const gridController = require('../controllers/planning/gridController');
const sectionController = require('../controllers/planning/sectionController');
const offeringController = require('../controllers/planning/offeringController');

// All planning grid routes require authentication and planning scope
router.use(validateToken);
router.use(attachScope);

// ============================================================================
// WARNING: Route order matters in Express.
// Literal paths (e.g. /sections/merge, /sections/bulk-update, /cycles/:id/sections/unique)
// MUST be registered BEFORE parameterized paths like /sections/:pk or /offerings/:id.
// ============================================================================

// --- Read Endpoints ---
router.get('/cycles/:id/offerings', gridController.getOfferings);
router.get('/cycles/:id/sections/unique', gridController.getUniqueSections);
router.get('/cycles/:id/sections', gridController.getSections);
router.get('/offerings/:id', gridController.getOffering);
router.get('/sections/:pk/history', gridController.getSectionHistory);

// --- Section Mutations ---
// Literal paths first
router.post('/sections/merge', sectionController.mergeSections);
router.post('/sections/bulk-update', sectionController.bulkUpdateSections);

// Parameterized section paths
router.patch('/sections/:pk', sectionController.patchSection);
router.delete('/sections/:pk', sectionController.cancelSection);
router.post('/sections/:pk/unmerge', sectionController.unmergeSection);

// --- Offering Mutations ---
router.patch('/offerings/:id', offeringController.patchOffering);
router.post('/offerings/:id/resplit', offeringController.resplitOffering);
router.post('/offerings/:id/sections', offeringController.addSection);
router.post('/offerings/:id/reletter', offeringController.reletterOffering);

module.exports = router;
