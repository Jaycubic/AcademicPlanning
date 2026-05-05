// server/routes/visitingFacultyPaymentRoutes.js
const express = require('express');
const router = express.Router();
const { getPayments, getUniqueValues, importFromSheet } = require('../controllers/visitingFacultyPaymentController');
const { validateToken } = require('../middleware/auth');

// GET /api/visiting-faculty-payment
router.get('/', validateToken, getPayments);

// GET /api/visiting-faculty-payment/unique?column=faculty_name&search=...
router.get('/unique', validateToken, getUniqueValues);

// POST /api/visiting-faculty-payment/import
router.post('/import', validateToken, importFromSheet);

module.exports = router;
