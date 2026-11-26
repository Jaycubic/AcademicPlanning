// server/routes/creditsAuditingRoutes.js
const express = require('express');
const router  = express.Router();
const ctrl    = require('../controllers/creditsAuditingController');
const { validateToken } = require('../../../middleware/auth');

// All routes require a valid session token
router.use(validateToken);

// ── Reference data ──────────────────────────────────────────────────────────
router.get('/unique-batches',       ctrl.getUniqueBatches);
router.get('/valid-academic-years', ctrl.getValidAcademicYears);
router.get('/valid-periods',        ctrl.getValidPeriods);
router.get('/check-cohort',         ctrl.checkCohort);
router.get('/fourth-year-ids',      ctrl.getFourthYearIds);

// ── Audit execution ─────────────────────────────────────────────────────────
router.post('/trigger',             ctrl.triggerCreditsAudit);

// ── Results ─────────────────────────────────────────────────────────────────
router.get('/data',                 ctrl.getAuditData);
router.get('/flagged',              ctrl.getFlaggedStudents);
router.get('/summary',              ctrl.getSummary);

module.exports = router;
