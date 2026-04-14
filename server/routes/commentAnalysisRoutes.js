// server/routes/commentAnalysisRoutes.js
const express    = require('express');
const router     = express.Router();
const ctrl       = require('../controllers/commentAnalysisController');
const { validateToken } = require('../middleware/auth');

// All sentiment endpoints require a valid token.
// The controller (ctrl) handles internal role checks (requireAdmin) where applicable.

// POST  /api/comment-analysis/run    – analyse new comments only
router.post('/run',   validateToken, ctrl.run);

// POST  /api/comment-analysis/rerun  – full rerun, clears prior results
router.post('/rerun', validateToken, ctrl.rerun);

// GET   /api/comment-analysis/status – pending vs done counts
router.get('/status', validateToken, ctrl.status);

// GET   /api/comment-analysis/stats  – sentiment breakdown with optional filters
router.get('/stats',  validateToken, ctrl.stats);

// GET   /api/comment-analysis/by-feedback/:feedbackId – single row lookup
router.get('/by-feedback/:feedbackId', validateToken, ctrl.byFeedback);

module.exports = router;