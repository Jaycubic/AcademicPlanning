// server/routes/PgMscAudit/PgElectiveCourseRoutes.js
const express = require('express');
const router = express.Router();
const { validateToken } = require('../../../../middleware/auth');
const pgElectiveCourseAuditController = require('../../controllers/PgMscAudit/pgElectiveCourseAuditController');

router.post('/trigger', validateToken, pgElectiveCourseAuditController.triggerElectiveCourseAudit);
router.get('/results', validateToken, pgElectiveCourseAuditController.getElectiveCourseResults);

module.exports = router;
