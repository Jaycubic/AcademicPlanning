// server/routes/PgMscAudit/PgGraduationProjectRoutes.js
const express = require('express');
const router = express.Router();
const { validateToken } = require('../../../../middleware/auth');
const pgGraduationProjectAuditController = require('../../controllers/PgMscAudit/pgGraduationProjectAuditController');

router.post('/trigger', validateToken, pgGraduationProjectAuditController.triggerGraduationProjectAudit);
router.get('/results', validateToken, pgGraduationProjectAuditController.getGraduationProjectResults);

module.exports = router;
