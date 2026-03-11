// server/routes/PgMscAudit/PgLiberalEducationRoutes.js
const express = require('express');
const router = express.Router();
const controller = require('../../controllers/PgMscAudit/pgLiberalEduAuditController');
const { verifyToken } = require('../../middleware/authMiddleware');

router.use(verifyToken);

router.post('/trigger', controller.triggerLiberalEducationAudit);
router.get('/results', controller.fetchLiberalEducationResults);
router.get('/valid-academic-years', controller.getValidAcademicYears);
router.get('/valid-periods', controller.getValidPeriods);

module.exports = router;
