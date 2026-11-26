// server/routes/planningWorkflowRoutes.js
'use strict';

const express = require('express');
const router = express.Router();
const { validateToken } = require('../../../middleware/auth');
const { attachScope } = require('../../../middleware/planningScope');
const workflowController = require('../controllers/planning/workflowController');

// All workflow routes require authentication and planning scope attachment
router.use(validateToken);
router.use(attachScope);

// Identity & Scope
router.get('/me/scope', workflowController.getScope);

// Submissions List & Rollup
router.get('/cycles/:id/submissions', workflowController.getSubmissions);

// Literal action routes (must precede :departmentId parameterized paths)
router.post('/cycles/:id/submissions/reopen', workflowController.reopen);
router.post('/cycles/:id/submissions/notify', workflowController.notify);

// Department Findings & State Transitions
router.get('/cycles/:id/submissions/:departmentId/findings', workflowController.getFindings);
router.post('/cycles/:id/submissions/:departmentId/submit', workflowController.submit);
router.post('/cycles/:id/submissions/:departmentId/return', workflowController.returnSubmission);
router.post('/cycles/:id/submissions/:departmentId/approve', workflowController.approve);

module.exports = router;
