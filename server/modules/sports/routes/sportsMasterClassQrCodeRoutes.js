// server/routes/sportsMasterClassQrCodeRoutes.js
const express = require('express');
const router = express.Router();
const multer = require('multer');
const sportsMasterClassQrCodeController = require('../controllers/sportsMasterClassQrCodeController');
const { validateToken } = require('../../../middleware/auth');

// Multer memory storage for QR uploads
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB max
});

function handleQrUpload(req, res, next) {
  upload.any()(req, res, (err) => {
    if (err) {
      console.error('[QR Upload] Multer error:', err);
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({ message: 'QR image is too large. Maximum size is 10MB.' });
      }
      return res.status(400).json({ message: `QR upload error: ${err.message}` });
    }

    // Pick first file if available (supports 'image', 'qr_image', or any field name)
    if (req.files && req.files.length > 0) {
      req.file = req.files[0];
      console.log('[QR Upload] Parsed file:', req.file.originalname, 'size:', req.file.size, 'field:', req.file.fieldname);
    } else {
      console.warn('[QR Upload] Warning: No file parsed in multipart request. Fields:', Object.keys(req.body || {}));
    }
    next();
  });
}

// Public endpoint to serve QR images directly without auth (for <img> tags in admin and student portal)
router.get('/image/:filename', sportsMasterClassQrCodeController.getImage);

// All QR management routes protected by validateToken
router.get('/', validateToken, sportsMasterClassQrCodeController.getAllQrCodes);
router.post('/', validateToken, handleQrUpload, sportsMasterClassQrCodeController.uploadQrCode);
router.patch('/:id/toggle-active', validateToken, sportsMasterClassQrCodeController.toggleActive);
router.delete('/:id', validateToken, sportsMasterClassQrCodeController.deleteQrCode);

module.exports = router;
