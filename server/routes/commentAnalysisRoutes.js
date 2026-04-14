// server/routes/commentAnalysisRoutes.js
const express    = require('express');
const router     = express.Router();
const ctrl       = require('../controllers/commentAnalysisController');
const { validateToken } = require('../middleware/auth'); // adjust path to your auth middleware

// All routes require authentication
router.use(validateToken);

// POST  /api/comment-analysis/run    – analyse new comments only (admin)
router.post('/run',   ctrl.run);

// POST  /api/comment-analysis/rerun  – full rerun, clears prior results (admin)
router.post('/rerun', ctrl.rerun);

// GET   /api/comment-analysis/status – pending vs done counts (admin)
router.get('/status', ctrl.status);

// GET   /api/comment-analysis/stats  – sentiment breakdown with optional filters (admin)
// Query params: term, department_account_name, primary_faculty_full_name
router.get('/stats',  ctrl.stats);

// GET   /api/comment-analysis/by-feedback/:feedbackId – single row (admin or own faculty)
router.get('/by-feedback/:feedbackId', ctrl.byFeedback);

module.exports = router;