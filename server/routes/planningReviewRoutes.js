// server/routes/planningReviewRoutes.js
'use strict';

const express = require('express');
const router = express.Router();
const { validateToken, requireAdmin } = require('../middleware/auth');
const reviewController = require('../controllers/planning/reviewController');

// Cycle-nested review routes
router.get('/cycles/:id/review/courses', validateToken, reviewController.getCourses);
router.get('/cycles/:id/review/summary', validateToken, reviewController.getSummary);
router.post('/cycles/:id/review/decisions', validateToken, requireAdmin, reviewController.setDecisions);
router.post('/cycles/:id/review/projections', validateToken, requireAdmin, reviewController.setProjections);
router.post('/cycles/:id/review/projections/prefill', validateToken, requireAdmin, reviewController.prefillProjections);

// Flat aliases
router.get('/review/courses', validateToken, reviewController.getCourses);
router.get('/review/summary', validateToken, reviewController.getSummary);
router.post('/review/decisions', validateToken, requireAdmin, reviewController.setDecisions);
router.post('/review/projections', validateToken, requireAdmin, reviewController.setProjections);
router.post('/review/projections/prefill', validateToken, requireAdmin, reviewController.prefillProjections);

module.exports = router;
