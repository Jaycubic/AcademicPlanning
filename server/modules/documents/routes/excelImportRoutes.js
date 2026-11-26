const express = require('express');
const router = express.Router();
const excelImportController = require('../controllers/excelImportController');
const { validateToken } = require('../../../middleware/auth');

router.post('/audit-excel', validateToken, excelImportController.importExcel);

module.exports = router;
