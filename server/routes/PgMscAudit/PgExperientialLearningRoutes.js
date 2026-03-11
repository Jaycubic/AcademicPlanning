// server/routes/PgMscAudit/PgExperientialLearningRoutes.js
const express = require('express');
const router = express.Router();
const authorize = require('../../middleware/authMiddleware');
const pgExperientialLearningAuditController = require('../../controllers/PgMscAudit/pgExperientialLearningAuditController');

router.post('/trigger', authorize(['admin', 'pgofficeManager']), pgExperientialLearningAuditController.triggerExperientialLearningAudit);
router.get('/results', authorize(['admin', 'pgofficeManager', 'pgofficeUser']), pgExperientialLearningAuditController.getExperientialLearningResults);

module.exports = router;
