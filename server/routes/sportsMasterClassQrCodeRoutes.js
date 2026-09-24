// server/routes/sportsMasterClassQrCodeRoutes.js
const express = require('express');
const router = express.Router();
const multer = require('multer');
const sportsMasterClassQrCodeController = require('../controllers/sportsMasterClassQrCodeController');
const { validateToken } = require('../middleware/auth');

// Multer memory storage for QR uploads
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB max
});

function handleQrUpload(req, res, next) {
  upload.single('image')(req, res, (err) => {
    if (err) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({ message: 'QR image is too large. Maximum size is 10MB.' });
      }
      return res.status(400).json({ message: `QR upload error: ${err.message}` });
    }

    if (!req.file) {
      return upload.single('qr_image')(req, res, (err2) => {
        if (err2) {
          return res.status(400).json({ message: `QR upload error: ${err2.message}` });
        }
        next();
      });
    }
    next();
  });
}

// All QR management routes protected by validateToken
router.get('/', validateToken, sportsMasterClassQrCodeController.getAllQrCodes);
router.post('/', validateToken, handleQrUpload, sportsMasterClassQrCodeController.uploadQrCode);
router.patch('/:id/toggle-active', validateToken, sportsMasterClassQrCodeController.toggleActive);
router.delete('/:id', validateToken, sportsMasterClassQrCodeController.deleteQrCode);

module.exports = router;
