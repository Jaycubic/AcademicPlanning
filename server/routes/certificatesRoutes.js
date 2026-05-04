// server/routes/certificatesRoutes.js
const express = require('express');
const router = express.Router();
const certificatesController = require('../controllers/certificatesController');
const { validateToken } = require('../middleware/auth');

// Upload route (admin)
router.post('/upload', validateToken, certificatesController.uploadStudentCertificates);

// Generate route (admin)
router.post('/generate', validateToken, certificatesController.triggerCertificateGeneration);

// Get certificates (paginated, query: ?page=1&search=foo) — authenticated users
router.get('/', validateToken, certificatesController.getCertificates);

// Get total count (query: ?search=foo) — authenticated users
router.get('/count', validateToken, certificatesController.getTotalCount);

module.exports = router;
