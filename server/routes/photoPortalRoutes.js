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
const jsonParser = express.json();

// Multer: store in memory (we forward the buffer to Rust)
// Max 30MB to handle large iPhone photos (Rust resizes + compresses to JPEG)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 30 * 1024 * 1024 },
});

// Validate student ID — returns portal token + prefilled data
router.post('/validate', jsonParser, ctrl.validate);

// Upload photo + update DOB/BloodGroup — requires portal token
router.post('/upload', upload.single('photo'), ctrl.upload);

// Terminate/cancel session immediately
router.post('/logout', jsonParser, ctrl.logout);

// Fetch student's existing photo securely using the portal token
router.get('/photo', ctrl.getExistingPhoto);

// Health check
router.get('/health', ctrl.health);

module.exports = router;
