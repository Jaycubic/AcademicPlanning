// server/routes/PgMscAudit/PgLiberalEducationRoutes.js
const express = require('express');
const router = express.Router();
const controller = require('../../controllers/PgMscAudit/pgLiberalEduAuditController');
const { validateToken } = require('../../../../middleware/auth');

router.post('/trigger', validateToken, controller.triggerLiberalEducationAudit);
router.get('/results', validateToken, controller.fetchLiberalEducationResults);
router.get('/valid-academic-years', validateToken, controller.getValidAcademicYears);
router.get('/valid-periods', validateToken, controller.getValidPeriods);

module.exports = router;
