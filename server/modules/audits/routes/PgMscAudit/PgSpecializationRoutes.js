// server/routes/PgMscAudit/PgSpecializationRoutes.js
const express = require('express');
const router = express.Router();
const controller = require('../../controllers/PgMscAudit/pgSpecializationAuditController');
const { validateToken } = require('../../../../middleware/auth');

router.post('/trigger', validateToken, controller.triggerSpecializationAudit);
router.get('/results/major', validateToken, controller.fetchSpecializationMajorResults);
router.get('/results/minor', validateToken, controller.fetchSpecializationMinorResults);
router.get('/valid-academic-years', validateToken, controller.getValidAcademicYears);
router.get('/valid-periods', validateToken, controller.getValidPeriods);

module.exports = router;
