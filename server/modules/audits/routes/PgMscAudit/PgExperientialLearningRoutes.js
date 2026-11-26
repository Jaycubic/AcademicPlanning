// server/routes/PgMscAudit/PgExperientialLearningRoutes.js
const express = require('express');
const router = express.Router();
const { validateToken } = require('../../../../middleware/auth');
const pgExperientialLearningAuditController = require('../../controllers/PgMscAudit/pgExperientialLearningAuditController');

router.post('/trigger', validateToken, pgExperientialLearningAuditController.triggerExperientialLearningAudit);
router.get('/results', validateToken, pgExperientialLearningAuditController.getExperientialLearningResults);

module.exports = router;
