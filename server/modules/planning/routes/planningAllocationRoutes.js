// server/routes/planningAllocationRoutes.js
'use strict';

const express = require('express');
const router = express.Router();
const { validateToken, requireAdmin } = require('../../../middleware/auth');
const allocationController = require('../controllers/planning/allocationController');

// Cycle-nested allocation routes
router.post('/cycles/:id/allocation/run', validateToken, requireAdmin, allocationController.runAllocation);
router.get('/cycles/:id/allocation/runs', validateToken, allocationController.getRuns);
router.get('/cycles/:id/allocation/runs/:runId', validateToken, allocationController.getRun);
router.get('/cycles/:id/allocation/rows', validateToken, allocationController.getRows);
router.get('/cycles/:id/allocation/students/:studentId', validateToken, allocationController.getStudentAllocations);
router.get('/cycles/:id/allocation/conflicts', validateToken, allocationController.getConflicts);
router.post('/cycles/:id/allocation/conflicts/:allocationId/acknowledge', validateToken, requireAdmin, allocationController.acknowledgeConflict);

// Flat aliases
router.get('/allocation/runs', validateToken, allocationController.getRuns);
router.get('/allocation/runs/:runId', validateToken, allocationController.getRun);
router.get('/allocation/rows', validateToken, allocationController.getRows);
router.get('/allocation/students/:studentId', validateToken, allocationController.getStudentAllocations);
router.get('/allocation/conflicts', validateToken, allocationController.getConflicts);
router.post('/allocation/conflicts/:id/acknowledge', validateToken, requireAdmin, allocationController.acknowledgeConflict);

module.exports = router;
