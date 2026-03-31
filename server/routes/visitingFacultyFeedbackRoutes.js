// server/routes/visitingFacultyFeedbackRoutes.js
const express = require('express');
const router  = express.Router();
const { validateToken } = require('../middleware/auth');
const ctrl = require('../controllers/visitingFacultyMidTermFeedbackController');

// GET /api/visiting-faculty-feedback
// Visiting Faculty: returns only their own feedback rows (scoped by email → Faculty.name)
router.get('/', validateToken, ctrl.getFeedbackForSelf);

// GET /api/visiting-faculty-feedback/admin
// Admin only: returns all visiting-faculty rows; accepts ?faculty_name= to narrow
router.get('/admin', validateToken, ctrl.getFeedbackForFacultyAdmin);

// GET /api/visiting-faculty-feedback/filter-values
// Returns distinct course offerings, departments (and faculty names for admin)
// scoped to the requester's role
router.get('/filter-values', validateToken, ctrl.getFilterValues);

module.exports = router;
