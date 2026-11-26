// server/routes/commentAnalysisRoutes.js

const express = require('express');
const router  = express.Router();
const ctrl    = require('../controllers/commentAnalysisController');
const { validateToken } = require('../../../middleware/auth');

// All sentiment endpoints require a valid token.

// POST  /api/comment-analysis/run    – dispatch only unanalysed comments to Apps Script
router.post('/run',    validateToken, ctrl.run);

// POST  /api/comment-analysis/rerun  – clear all prior results, then dispatch everything
router.post('/rerun',  validateToken, ctrl.rerun);

// GET   /api/comment-analysis/status – { total_with_comments, analysed, pending, complete }
router.get('/status',  validateToken, ctrl.status);

// GET   /api/comment-analysis/stats  – sentiment breakdown; supports ?term=&faculty= filters
router.get('/stats',   validateToken, ctrl.stats);

// GET   /api/comment-analysis/by-feedback/:feedbackId – single row lookup
router.get('/by-feedback/:feedbackId', validateToken, ctrl.byFeedback);

module.exports = router;