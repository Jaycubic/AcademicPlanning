// server/routes/photoPortalRoutes.js
//
// Public routes for the Photo Upload Portal.
// ⚠️  These routes are NOT protected by validateToken or requireAdmin.
// The Rust microservice handles its own JWT validation internally.
//
// ⚠️  This router is mounted BEFORE global body-parsers in app.js to prevent
// express.json() from consuming the multipart stream before multer can parse it.
// Therefore we must add express.json() explicitly to non-multipart routes.

const express = require('express');
const router = express.Router();
const multer = require('multer');
const ctrl = require('../controllers/photoPortalController');

// JSON parser for non-multipart routes (since global body-parsers run after this router)
const jsonParser = express.json({ limit: '1mb' });

// Multer: store in memory (we forward the buffer to Rust)
// Max 30MB to handle large iPhone photos (Rust resizes + compresses to JPEG)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 30 * 1024 * 1024 },
});

// Wrapper: catches multer/busboy errors and returns a clean JSON response
// instead of crashing with "Unexpected end of form"
function handleMulterUpload(req, res, next) {
  upload.single('photo')(req, res, (err) => {
    if (err) {
      console.error('[PhotoPortal] Multer/upload error:', err.message);
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({
          message: 'Photo file is too large. Maximum size is 30MB.',
        });
      }
      // "Unexpected end of form" and other busboy stream errors
      return res.status(400).json({
        message: 'Photo upload failed — the file may be too large or the connection was interrupted. Please try again.',
      });
    }
    next();
  });
}

// Validate student ID — returns portal token + prefilled data
router.post('/validate', jsonParser, ctrl.validate);

// Upload photo + update DOB/BloodGroup — requires portal token
router.post('/upload', handleMulterUpload, ctrl.upload);

// Terminate/cancel session immediately
router.post('/logout', jsonParser, ctrl.logout);

// Fetch student's existing photo securely using the portal token
router.get('/photo', ctrl.getExistingPhoto);

// Health check
router.get('/health', ctrl.health);

module.exports = router;
