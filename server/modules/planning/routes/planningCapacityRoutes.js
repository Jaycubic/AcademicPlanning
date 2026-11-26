// server/routes/planningCapacityRoutes.js
'use strict';

const express = require('express');
const router = express.Router();
const { validateToken, requireAdmin } = require('../../../middleware/auth');
const capacityController = require('../controllers/planning/capacityController');

// Cycle-nested capacity routes
router.get('/cycles/:id/capacity/courses', validateToken, capacityController.getCourses);
router.put('/cycles/:id/capacity/courses', validateToken, requireAdmin, capacityController.setCapacity);
router.post('/cycles/:id/capacity/reconcile', validateToken, requireAdmin, capacityController.reconcile);
router.post('/cycles/:id/capacity/bulk-reconcile', validateToken, requireAdmin, capacityController.bulkReconcile);
router.post('/cycles/:id/capacity/unreconcile', validateToken, requireAdmin, capacityController.unreconcile);
router.get('/cycles/:id/capacity/summary', validateToken, capacityController.getSummary);
router.post('/cycles/:id/capacity/freeze-demand', validateToken, requireAdmin, capacityController.freezeDemand);

// Flat aliases
router.get('/capacity/courses', validateToken, capacityController.getCourses);
router.put('/capacity/courses', validateToken, requireAdmin, capacityController.setCapacity);
router.post('/capacity/reconcile', validateToken, requireAdmin, capacityController.reconcile);
router.post('/capacity/bulk-reconcile', validateToken, requireAdmin, capacityController.bulkReconcile);
router.post('/capacity/unreconcile', validateToken, requireAdmin, capacityController.unreconcile);
router.get('/capacity/summary', validateToken, capacityController.getSummary);
router.post('/capacity/freeze-demand', validateToken, requireAdmin, capacityController.freezeDemand);

module.exports = router;
