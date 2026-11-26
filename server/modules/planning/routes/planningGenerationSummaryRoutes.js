// server/routes/planningGenerationSummaryRoutes.js
'use strict';

const express = require('express');
const router = express.Router();
const { validateToken } = require('../../../middleware/auth');
const { attachScope } = require('../../../middleware/planningScope');
const generationSummaryController = require('../controllers/planning/generationSummaryController');

// All summary routes require token authentication and scope attachment
router.use(validateToken);
router.use(attachScope);

/**
 * GET /api/planning/cycles/:id/summary
 * Get current plan summary
 */
router.get(
  '/cycles/:id/summary',
  generationSummaryController.getCurrentSummary
);

/**
 * GET /api/planning/cycles/:id/summary/schools
 * Get school-level summary
 */
router.get(
  '/cycles/:id/summary/schools',
  generationSummaryController.getSchools
);

/**
 * GET /api/planning/cycles/:id/summary/departments
 * Get department-level summary
 */
router.get(
  '/cycles/:id/summary/departments',
  generationSummaryController.getDepartments
);

/**
 * GET /api/planning/cycles/:id/summary/unique-courses
 * Get unique course summary
 */
router.get(
  '/cycles/:id/summary/unique-courses',
  generationSummaryController.getUniqueCourses
);

/**
 * GET /api/planning/cycles/:id/summary/sufficiency
 * Get faculty sufficiency summary
 */
router.get(
  '/cycles/:id/summary/sufficiency',
  generationSummaryController.getSufficiency
);

/**
 * GET /api/planning/cycles/:id/summary/sources
 * Get generation source summary
 */
router.get(
  '/cycles/:id/summary/sources',
  generationSummaryController.getSources
);

module.exports = router;
