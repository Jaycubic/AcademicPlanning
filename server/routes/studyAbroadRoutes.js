// server/routes/studyAbroadRoutes.js
const express = require('express');
const router = express.Router();
const studyAbroadImportController = require('../controllers/studyAbroadImportController');
const { requireAuth } = require('../middleware/auth');

router.post('/upload', requireAuth, studyAbroadImportController.importExcel);
router.get('/', requireAuth, studyAbroadImportController.getAllStudyAbroad);
router.get('/unique', requireAuth, studyAbroadImportController.getUnique);

module.exports = router;
