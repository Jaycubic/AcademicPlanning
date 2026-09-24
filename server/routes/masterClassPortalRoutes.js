// server/routes/masterClassPortalRoutes.js
//
// Public routes for the Sports MasterClass Registration Portal.
// ⚠️  These routes are NOT protected by validateToken or requireAdmin.
//
// ⚠️  This router is mounted BEFORE global body-parsers in app.js
// (consistent with photoPortalRoutes.js).
// Therefore we must add express.json() explicitly to JSON routes.

const express = require('express');
const router = express.Router();
const ctrl = require('../controllers/masterClassPortalController');

// JSON parser for requests mounted before global body-parsers
const jsonParser = express.json({ limit: '1mb' });

// Check registration window status, emergency override, and current fee
router.get('/status', ctrl.getStatus);

// Validate student ID & retrieve eligible courses and active events
router.post('/lookup', jsonParser, ctrl.lookup);

// Fetch a randomly rotated active payment QR code
router.get('/active-qr', ctrl.getActiveQr);

// Register student for one MasterClass event
router.post('/register', jsonParser, ctrl.register);

// Health check endpoint
router.get('/health', ctrl.health);

module.exports = router;
