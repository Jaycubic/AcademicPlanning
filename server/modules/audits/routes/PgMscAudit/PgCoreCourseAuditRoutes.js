// server/routes/PgMscAudit/PgCoreCourseAuditRoutes.js
const express = require('express');
const router = express.Router();
const PgCoreCourseAuditController = require('../../controllers/PgMscAudit/PgCoreCourseAuditController');
const { validateToken } = require('../../../../middleware/auth');


// Filter endpoints
router.get('/unique-batches', validateToken, PgCoreCourseAuditController.getUniqueBatches);
router.get('/valid-academic-years', validateToken, PgCoreCourseAuditController.getValidAcademicYears);
router.get('/valid-periods', validateToken, PgCoreCourseAuditController.getValidPeriods);

// Audit execution
router.post('/trigger', validateToken, PgCoreCourseAuditController.triggerCoreCourseAudit);

// Data retrieval
router.get('/audit-data', validateToken, PgCoreCourseAuditController.getAuditData);

module.exports = router;
