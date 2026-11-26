// server/routes/planningReportRoutes.js
'use strict';

const express = require('express');
const router = express.Router();
const { validateToken } = require('../../../middleware/auth');
const { attachScope } = require('../../../middleware/planningScope');
const reportController = require('../controllers/planning/reportController');

// All report and export routes require authentication and planning scope
router.use(validateToken);
router.use(attachScope);

// Summaries
router.get('/cycles/:id/summary/school', reportController.getSchoolSummary);
router.get('/cycles/:id/summary/department', reportController.getDepartmentSummary);
router.get('/cycles/:id/summary/unique-courses', reportController.getUniqueCourses);
router.get('/cycles/:id/summary/faculty-sufficiency', reportController.getFacultySufficiency);
router.get('/cycles/:id/summary/faculty-list', reportController.getFacultyList);
router.get('/cycles/:id/summary/faculty-load', reportController.getFacultyLoad);

// Export Job and Direct Download
router.get('/cycles/:id/export', reportController.directExport);
router.get('/cycles/:id/export-xlsx', reportController.directExport);
router.get('/cycles/:id/export/direct', reportController.directExport);
router.post('/cycles/:id/export/direct', reportController.directExport);
router.post('/cycles/:id/export', reportController.startExport);
router.get('/exports/:fileId', reportController.downloadExport);

// Parity & Quality Assurance
router.get('/cycles/:id/parity', reportController.getParity);
router.get('/cycles/:id/golden-parity', reportController.getGoldenParity);

// Timetable Readiness & Feed
router.get('/cycles/:id/timetable-readiness', reportController.getTimetableReadiness);
router.get('/cycles/:id/timetable-feed', reportController.getTimetableFeed);

// Audit Logs
router.get('/cycles/:id/audit', reportController.getAudit);
router.get('/cycles/:id/audit/:logId', reportController.getAuditDetail);

module.exports = router;
