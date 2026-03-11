// server/routes/PgMscAudit/PgGraduationProjectRoutes.js
const express = require('express');
const router = express.Router();
const authorize = require('../../middleware/authMiddleware');
const pgGraduationProjectAuditController = require('../../controllers/PgMscAudit/pgGraduationProjectAuditController');

router.post('/trigger', authorize(['admin', 'pgofficeManager']), pgGraduationProjectAuditController.triggerGraduationProjectAudit);
router.get('/results', authorize(['admin', 'pgofficeManager', 'pgofficeUser']), pgGraduationProjectAuditController.getGraduationProjectResults);

module.exports = router;
