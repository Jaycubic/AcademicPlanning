const express = require('express');
const router = express.Router();
const pdfController = require('../controllers/pdfController');
const { validateToken, requireAdmin } = require('../../../middleware/auth'); // Import validateToken and requireAdmin middlewares

// Add validateToken and requireAdmin middlewares to the /generate route
router.post('/generate', validateToken, requireAdmin, pdfController.triggerPDFGeneration);

// 4th Year Honours ID card generation — pulls data from PSQL fourth_year_student_data
router.post('/generate-fourth-year', validateToken, requireAdmin, pdfController.triggerFourthYearPDFGeneration);

// ── Validity Date Update Routes ──────────────────────────────────────────────
// Regular students (MySQL / StudentData)
router.put('/validity/batch', validateToken, requireAdmin, pdfController.updateValidityByBatch);
router.put('/validity/student', validateToken, requireAdmin, pdfController.updateValidityByStudent);

// 4th Year students (PostgreSQL / FourthYearStudentData)
router.put('/validity/fourth-year/batch', validateToken, requireAdmin, pdfController.updateFourthYearValidityByBatch);
router.put('/validity/fourth-year/student', validateToken, requireAdmin, pdfController.updateFourthYearValidityByStudent);

module.exports = router;
