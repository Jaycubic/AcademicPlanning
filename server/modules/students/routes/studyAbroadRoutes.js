// server/routes/studyAbroadRoutes.js
const express = require('express');
const router = express.Router();
const studyAbroadImportController = require('../controllers/studyAbroadImportController');
const { validateToken } = require('../../../middleware/auth');

router.post('/upload', validateToken, studyAbroadImportController.importExcel);
router.post('/upload-from-sheet', validateToken, studyAbroadImportController.importFromSheet);
router.get('/', validateToken, studyAbroadImportController.getAllStudyAbroad);
router.get('/unique', validateToken, studyAbroadImportController.getUnique);

module.exports = router;
