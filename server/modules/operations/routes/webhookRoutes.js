// server/routes/webhookRoutes.js
//
// Inbound webhook routes — called by external services, NOT by the frontend.
// No auth middleware here; each handler validates its own secret.

const express = require('express');
const router  = express.Router();
const { handleSentimentCallback } = require('../controllers/webhookController');

// POST /api/webhooks/sentiment
// Called by the Google Apps Script agent with batch sentiment results.
router.post('/sentiment', handleSentimentCallback);

module.exports = router;