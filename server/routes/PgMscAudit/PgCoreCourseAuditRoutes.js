// server/routes/PgMscAudit/PgCoreCourseAuditRoutes.js
const express = require('express');
const router = express.Router();
const PgCoreCourseAuditController = require('../../controllers/PgMscAudit/PgCoreCourseAuditController');

// Filter endpoints
router.get('/unique-batches', PgCoreCourseAuditController.getUniqueBatches);
router.get('/valid-academic-years', PgCoreCourseAuditController.getValidAcademicYears);
router.get('/valid-periods', PgCoreCourseAuditController.getValidPeriods);

// Audit execution
router.post('/trigger', PgCoreCourseAuditController.triggerCoreCourseAudit);

// Data retrieval
router.get('/audit-data', PgCoreCourseAuditController.getAuditData);

module.exports = router;
