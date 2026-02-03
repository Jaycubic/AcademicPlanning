const express = require('express');
const router = express.Router();
const excelImportController = require('../controllers/excelImportController');

router.post('/audit-excel', excelImportController.importExcel);

module.exports = router;
