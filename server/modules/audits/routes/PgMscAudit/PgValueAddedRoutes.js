// server/routes/PgMscAudit/PgValueAddedRoutes.js
const express = require('express');
const router = express.Router();
const controller = require('../../controllers/PgMscAudit/pgValueAddedAuditController');
const { validateToken } = require('../../../../middleware/auth');

router.post('/trigger', validateToken, controller.triggerValueAddedAudit);
router.get('/results', validateToken, controller.getValueAddedResults);

module.exports = router;
