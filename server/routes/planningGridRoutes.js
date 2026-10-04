// server/routes/planningGridRoutes.js
'use strict';

const express = require('express');
const router = express.Router();
const { validateToken } = require('../middleware/auth');

const gridController = require('../controllers/planning/gridController');
const sectionController = require('../controllers/planning/sectionController');
const offeringController = require('../controllers/planning/offeringController');

// ============================================================================
// WARNING: Route order matters in Express.
// Literal paths (e.g. /sections/merge, /sections/bulk-update, /cycles/:id/sections/unique)
// MUST be registered BEFORE parameterized paths like /sections/:pk or /offerings/:id.
// ============================================================================

// --- Read Endpoints ---
router.get('/cycles/:id/offerings', validateToken, gridController.getOfferings);
router.get('/cycles/:id/sections/unique', validateToken, gridController.getUniqueSections);
router.get('/cycles/:id/sections', validateToken, gridController.getSections);
router.get('/offerings/:id', validateToken, gridController.getOffering);
router.get('/sections/:pk/history', validateToken, gridController.getSectionHistory);

// --- Section Mutations ---
// Literal paths first
router.post('/sections/merge', validateToken, sectionController.mergeSections);
router.post('/sections/bulk-update', validateToken, sectionController.bulkUpdateSections);

// Parameterized section paths
router.patch('/sections/:pk', validateToken, sectionController.patchSection);
router.delete('/sections/:pk', validateToken, sectionController.cancelSection);
router.post('/sections/:pk/unmerge', validateToken, sectionController.unmergeSection);

// --- Offering Mutations ---
router.patch('/offerings/:id', validateToken, offeringController.patchOffering);
router.post('/offerings/:id/resplit', validateToken, offeringController.resplitOffering);
router.post('/offerings/:id/sections', validateToken, offeringController.addSection);
router.post('/offerings/:id/reletter', validateToken, offeringController.reletterOffering);

module.exports = router;
