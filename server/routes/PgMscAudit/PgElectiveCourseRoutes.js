// server/routes/PgMscAudit/PgElectiveCourseRoutes.js
const express = require('express');
const router = express.Router();
const authorize = require('../../middleware/authMiddleware');
const pgElectiveCourseAuditController = require('../../controllers/PgMscAudit/pgElectiveCourseAuditController');

router.post('/trigger', authorize(['admin', 'pgofficeManager']), pgElectiveCourseAuditController.triggerElectiveCourseAudit);
router.get('/results', authorize(['admin', 'pgofficeManager', 'pgofficeUser']), pgElectiveCourseAuditController.getElectiveCourseResults);

module.exports = router;
