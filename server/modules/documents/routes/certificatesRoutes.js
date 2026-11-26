// server/routes/certificatesRoutes.js
const express = require('express');
const router = express.Router();
const certificatesController = require('../controllers/certificatesController');
const { validateToken } = require('../../../middleware/auth');

// Import route (admin)
router.post('/import', validateToken, certificatesController.importCertificatesData);

// Generate route (admin)
router.post('/generate', validateToken, certificatesController.triggerCertificateGeneration);

// Get certificates (paginated, query: ?page=1&search=foo) — authenticated users
router.get('/', validateToken, certificatesController.getCertificates);

// Get total count (query: ?search=foo) — authenticated users
router.get('/count', validateToken, certificatesController.getTotalCount);

// Poll job status
router.get('/job/:id/status', validateToken, certificatesController.getJobStatus);

// Cancel a queued / active job (called on page unload)
router.delete('/job/:id', validateToken, certificatesController.cancelJob);

module.exports = router;
