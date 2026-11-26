// server/routes/FacultyProfileRoutes.js
const express = require('express');
const router = express.Router();
const FacultyProfileController = require('../controllers/FacultyProfileController');
const { validateToken } = require('../../../middleware/auth');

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
router.get('/my/profile',                validateToken, FacultyProfileController.getOwnProfile);
router.get('/:employee_id',              validateToken, FacultyProfileController.getProfile);
router.put('/my/profile',                validateToken, FacultyProfileController.updateOwnProfile);
router.put('/:employee_id',              validateToken, FacultyProfileController.updateProfile);

// ── File upload routes (Individual Faculty / "my") ───────────────────────────
router.post('/my/upload/pan',            validateToken, FacultyProfileController.identifyFaculty, handleMulter(FacultyProfileController.multerPan),        (req, res) => { req.params.type = 'pan';             FacultyProfileController.uploadOwnAttachment(req, res); });
router.post('/my/upload/aadhar',         validateToken, FacultyProfileController.identifyFaculty, handleMulter(FacultyProfileController.multerAadhar),      (req, res) => { req.params.type = 'aadhar';          FacultyProfileController.uploadOwnAttachment(req, res); });
router.post('/my/upload/photo',          validateToken, FacultyProfileController.identifyFaculty, handleMulter(FacultyProfileController.multerPhoto),       (req, res) => { req.params.type = 'photo';           FacultyProfileController.uploadOwnAttachment(req, res); });
router.post('/my/upload/cheque',         validateToken, FacultyProfileController.identifyFaculty, handleMulter(FacultyProfileController.multerCheque),      (req, res) => { req.params.type = 'cheque';          FacultyProfileController.uploadOwnAttachment(req, res); });
router.post('/my/upload/rctc',           validateToken, FacultyProfileController.identifyFaculty, handleMulter(FacultyProfileController.multerRctc),        (req, res) => { req.params.type = 'rctc';            FacultyProfileController.uploadOwnAttachment(req, res); });
router.post('/my/upload/driving-license',validateToken, FacultyProfileController.identifyFaculty, handleMulter(FacultyProfileController.multerDrivingLic), (req, res) => { req.params.type = 'driving-license'; FacultyProfileController.uploadOwnAttachment(req, res); });

// ── File upload routes (Admin) ────────────────────────────────────────────────
router.post('/:employee_id/pan',             validateToken, handleMulter(FacultyProfileController.multerPan),        FacultyProfileController.uploadPanCard);
router.post('/:employee_id/aadhar',          validateToken, handleMulter(FacultyProfileController.multerAadhar),      FacultyProfileController.uploadAadharCard);
router.post('/:employee_id/photo',           validateToken, handleMulter(FacultyProfileController.multerPhoto),       FacultyProfileController.uploadSelfPhoto);
router.post('/:employee_id/cheque',          validateToken, handleMulter(FacultyProfileController.multerCheque),      FacultyProfileController.uploadCancelCheque);
router.post('/:employee_id/rctc',            validateToken, handleMulter(FacultyProfileController.multerRctc),        FacultyProfileController.uploadRctc);
router.post('/:employee_id/driving-license', validateToken, handleMulter(FacultyProfileController.multerDrivingLic), FacultyProfileController.uploadDrivingLicense);

// Attachment download/preview
router.get('/my/attachment/:type',           validateToken, FacultyProfileController.serveOwnAttachment);
router.get('/:employee_id/attachment/:type', validateToken, FacultyProfileController.serveAttachment);

module.exports = router;
