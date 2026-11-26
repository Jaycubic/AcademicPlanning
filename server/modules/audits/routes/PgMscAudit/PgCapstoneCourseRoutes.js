// server/routes/PgMscAudit/PgCapstoneCourseRoutes.js
const express = require('express');
const router = express.Router();
const controller = require('../../controllers/PgMscAudit/pgCapstoneCourseAuditController');
const { validateToken } = require('../../../../middleware/auth');

router.post('/trigger', validateToken, controller.triggerCapstoneCourseAudit);
router.get('/results', validateToken, controller.fetchCapstoneCourseResults);
router.get('/valid-academic-years', validateToken, controller.getValidAcademicYears);
router.get('/valid-periods', validateToken, controller.getValidPeriods);

module.exports = router;
