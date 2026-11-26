// server/routes/visitingFacultyFeedbackRoutes.js
const express = require('express');
const router  = express.Router();
const { validateToken } = require('../../../middleware/auth');
const ctrl = require('../controllers/visitingFacultyMidTermFeedbackController');

// ── Visiting Faculty (self) ───────────────────────────────────────────────────
// GET /api/visiting-faculty-feedback
// Returns all feedback rows where the logged-in faculty appears in any slot.
router.get('/', validateToken, ctrl.getFeedbackForSelf);

// ── Admin: per-faculty dashboard ─────────────────────────────────────────────
// GET /api/visiting-faculty-feedback/admin/faculty-list
// Returns all distinct visiting faculty names (for the admin faculty selector).
// Must be declared BEFORE /admin to avoid route shadowing.
router.get('/admin/faculty-list', validateToken, ctrl.getVisitingFacultyList);

// GET /api/visiting-faculty-feedback/admin?faculty_name=<name>
// Returns feedback rows for one specific visiting faculty. Requires faculty_name.
router.get('/admin', validateToken, ctrl.getFeedbackForFacultyAdmin);

// ── Filter values ─────────────────────────────────────────────────────────────
// GET /api/visiting-faculty-feedback/filter-values
// Returns distinct course offerings and departments scoped to the requester's role.
router.get('/filter-values', validateToken, ctrl.getFilterValues);

module.exports = router;