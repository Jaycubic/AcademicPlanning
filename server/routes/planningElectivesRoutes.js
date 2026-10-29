// server/routes/planningElectivesRoutes.js
'use strict';

const express = require('express');
const router = express.Router();
const { validateToken, requireAdmin } = require('../middleware/auth');
const electivesController = require('../controllers/planning/electivesController');

// Cycle-nested electives routes
router.get('/cycles/:id/electives/courses', validateToken, electivesController.getCourses);
router.get('/cycles/:id/electives/students/:studentId', validateToken, electivesController.getStudentElectives);
router.post('/cycles/:id/electives/force', validateToken, requireAdmin, electivesController.forceAllocate);
router.post('/cycles/:id/electives/unforce', validateToken, requireAdmin, electivesController.unforce);
router.post('/cycles/:id/electives/release', validateToken, requireAdmin, electivesController.release);
router.get('/cycles/:id/electives/credit-shortfall', validateToken, electivesController.getCreditShortfall);
router.get('/cycles/:id/electives/needs-reselect', validateToken, electivesController.getNeedsReselect);
router.post('/cycles/:id/electives/low-enrolment/drop', validateToken, requireAdmin, electivesController.dropLowEnrolment);
router.post('/cycles/:id/electives/approve-all', validateToken, requireAdmin, electivesController.approveAllElectives);

// Selection Window & Configuration routes
router.get('/cycles/:id/electives/selection-config', validateToken, electivesController.getSelectionConfig);
router.put('/cycles/:id/electives/selection-config', validateToken, requireAdmin, electivesController.saveSelectionConfig);
router.get('/cycles/:id/electives/selection-config/preview', validateToken, electivesController.getSelectionPreview);
router.post('/cycles/:id/electives/selection-config/publish', validateToken, requireAdmin, electivesController.publishSelectionWindow);
router.post('/cycles/:id/electives/selection-config/pause', validateToken, requireAdmin, electivesController.pauseSelectionWindow);
router.post('/cycles/:id/electives/selection-config/resume', validateToken, requireAdmin, electivesController.resumeSelectionWindow);
router.post('/cycles/:id/electives/selection-config/close', validateToken, requireAdmin, electivesController.closeSelectionWindow);


// Import routes
router.post('/cycles/:id/electives/import/sheet', validateToken, requireAdmin, electivesController.importFromSheet);
router.post('/cycles/:id/electives/import/upload', validateToken, requireAdmin, electivesController.importFromUpload);
router.get('/cycles/:id/electives/import/:importId', validateToken, electivesController.getImport);
router.get('/cycles/:id/electives/import/:importId/preview', validateToken, electivesController.previewImport);
router.post('/cycles/:id/electives/import/:importId/commit', validateToken, requireAdmin, electivesController.commitImport);
router.post('/cycles/:id/electives/import/:importId/discard', validateToken, requireAdmin, electivesController.discardImport);

// Flat aliases
router.get('/electives/courses', validateToken, electivesController.getCourses);
router.get('/electives/students/:studentId', validateToken, electivesController.getStudentElectives);
router.post('/electives/force', validateToken, requireAdmin, electivesController.forceAllocate);
router.post('/electives/unforce', validateToken, requireAdmin, electivesController.unforce);
router.post('/electives/release', validateToken, requireAdmin, electivesController.release);
router.get('/electives/credit-shortfall', validateToken, electivesController.getCreditShortfall);
router.get('/electives/needs-reselect', validateToken, electivesController.getNeedsReselect);
router.post('/electives/low-enrolment/drop', validateToken, requireAdmin, electivesController.dropLowEnrolment);
router.post('/electives/approve-all', validateToken, requireAdmin, electivesController.approveAllElectives);

module.exports = router;
