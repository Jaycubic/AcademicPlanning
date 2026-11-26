// server/routes/endTermFeedbackDashboardRoutes.js
const express = require('express');
const router = express.Router();
const endTermFeedbackDashboardController = require('../controllers/endTermFeedbackDashboardController');
const { validateToken } = require('../../../middleware/auth');

// ── Admin Feedback Analytics Dashboard ───────────────────────────────────────
// All routes require a valid token; the controller enforces admin-only access.

// GET /api/end-term-feedback-dashboard/terms
// Returns all distinct terms for the term selector dropdown.
router.get('/terms', validateToken, endTermFeedbackDashboardController.getTerms);

// GET /api/end-term-feedback-dashboard/departments?term=...
// Returns distinct departments for the department selector dropdown.
router.get('/departments', validateToken, endTermFeedbackDashboardController.getDepartments);

// GET /api/end-term-feedback-dashboard/kpis?term=...&department=...
// Top-level KPI summary cards.
router.get('/kpis', validateToken, endTermFeedbackDashboardController.getKpis);

// GET /api/end-term-feedback-dashboard/course-ratings?term=...&department=...
// Per-course instructor avg vs course avg (bar chart) + course detail table.
router.get('/course-ratings', validateToken, endTermFeedbackDashboardController.getCourseRatings);

// GET /api/end-term-feedback-dashboard/question-averages?term=...&department=...
// Per-question averages for radar chart (teaching effectiveness) and
// horizontal bar chart (student learning outcomes).
router.get('/question-averages', validateToken, endTermFeedbackDashboardController.getQuestionAverages);

// GET /api/end-term-feedback-dashboard/department-participation?term=...
// Booked vs responded per department (grouped bar chart).
router.get('/department-participation', validateToken, endTermFeedbackDashboardController.getDepartmentParticipation);

module.exports = router;
