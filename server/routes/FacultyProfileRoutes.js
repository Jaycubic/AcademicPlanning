// server/routes/FacultyProfileRoutes.js
const express = require('express');
const router = express.Router();
const FacultyProfileController = require('../controllers/FacultyProfileController');
const { validateToken } = require('../middleware/auth');

// ── Helper: wrap multer errors so they return JSON ───────────────────────────
function handleMulter(multerMiddleware) {
  return (req, res, next) => {
    multerMiddleware(req, res, (err) => {
      if (err) {
        return res.status(400).json({ message: err.message || 'File upload error' });
      }
      next();
    });
  };
}

// Faculty profile routes
router.get('/',                          validateToken, FacultyProfileController.getAllProfiles);
router.get('/:employee_id',              validateToken, FacultyProfileController.getProfile);
router.put('/:employee_id',              validateToken, FacultyProfileController.updateProfile);

// File upload routes
router.post('/:employee_id/pan',         validateToken, handleMulter(FacultyProfileController.multerPan),    FacultyProfileController.uploadPanCard);
router.post('/:employee_id/aadhar',      validateToken, handleMulter(FacultyProfileController.multerAadhar), FacultyProfileController.uploadAadharCard);
router.post('/:employee_id/photo',       validateToken, handleMulter(FacultyProfileController.multerPhoto),  FacultyProfileController.uploadSelfPhoto);
router.post('/:employee_id/cheque',      validateToken, handleMulter(FacultyProfileController.multerCheque), FacultyProfileController.uploadCancelCheque);

// Attachment download/preview
router.get('/:employee_id/attachment/:type', validateToken, FacultyProfileController.serveAttachment);

module.exports = router;
