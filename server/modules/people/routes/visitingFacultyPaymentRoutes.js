// server/routes/visitingFacultyPaymentRoutes.js
const express = require('express');
const router = express.Router();
const {
  getPayments, getUniqueValues, importFromSheet,
  getPaymentsForSelf, getTotalCreditedToBank
} = require('../controllers/visitingFacultyPaymentController');
const { validateToken } = require('../../../middleware/auth');

// GET /api/visiting-faculty-payment/me
router.get('/me', validateToken, getPaymentsForSelf);

// GET /api/visiting-faculty-payment
router.get('/', validateToken, getPayments);

// GET /api/visiting-faculty-payment/unique?column=faculty_name&search=...
router.get('/unique', validateToken, getUniqueValues);

// GET /api/visiting-faculty-payment/total-credited
router.get('/total-credited', validateToken, getTotalCreditedToBank);

// POST /api/visiting-faculty-payment/import
router.post('/import', validateToken, importFromSheet);

module.exports = router;
