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
const multer = require('multer');
const ctrl = require('../controllers/masterClassPortalController');

// Multer in-memory storage for screenshot uploads
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 }, // 25MB max buffer limit to prevent truncation on large raw/high-res captures
});

function handleMulterUpload(req, res, next) {
  upload.single('screenshot')(req, res, (err) => {
    if (err) {
      console.error('[MasterClassPortal] Multer/upload error:', err.message);
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({
          quality_passed: false,
          reasons: ['Screenshot file exceeds maximum size of 25MB.'],
        });
      }
      return res.status(400).json({
        quality_passed: false,
        reasons: ['Screenshot upload failed (file stream interrupted or invalid). Please try again.'],
      });
    }
    next();
  });
}

// JSON parser for requests mounted before global body-parsers
const jsonParser = express.json({ limit: '1mb' });

// Upload screenshot for synchronous quality gate check
router.post('/upload-screenshot', handleMulterUpload, ctrl.uploadScreenshot);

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
