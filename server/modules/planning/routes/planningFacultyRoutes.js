// server/routes/planningFacultyRoutes.js
'use strict';

const express = require('express');
const router = express.Router();
const { validateToken } = require('../../../middleware/auth');
const { attachScope } = require('../../../middleware/planningScope');
const facultyController = require('../controllers/planning/facultyController');

// All faculty routes require authentication and planning scope attachment
router.use(validateToken);
router.use(attachScope);

// --- Literal Faculty Routes (must precede /faculty/:id/* parameterized paths) ---
router.get('/faculty/search', facultyController.search);
router.get('/faculty/unlinked', facultyController.getUnlinked);
router.get('/faculty/aliases', facultyController.getAliases);
router.post('/faculty/aliases', facultyController.createAlias);
router.delete('/faculty/aliases/:id', facultyController.deleteAlias);
router.post('/faculty/feedback-bulk', facultyController.feedbackBulk);
router.post('/faculty/feedback-index/refresh', facultyController.refreshFeedbackIndex);

// --- Parameterized Faculty Routes ---
router.get('/faculty/:id/feedback-summary', facultyController.getFeedbackSummary);
router.get('/faculty/:id/load', facultyController.getLoad);

// --- Course History ---
router.get('/courses/:courseCode/faculty-history', facultyController.getCourseFacultyHistory);

// --- Section Faculty Assignment Routes ---
// Literal path first
router.post('/sections/bulk-assign', facultyController.bulkAssign);
// Parameterized path
router.put('/sections/:pk/faculty', facultyController.setSectionFaculty);

module.exports = router;
