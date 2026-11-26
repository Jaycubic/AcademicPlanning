// server/routes/sportsMasterClassRegistrationRoutes.js
const express = require('express');
const router = express.Router();
const multer = require('multer');
const sportsMasterClassRegistrationController = require('../controllers/sportsMasterClassRegistrationController');
const { validateToken, validateTokenOnlyJwt } = require('../../../middleware/auth');

// Multer for admin screenshot replacement (memory storage, 8 MB limit)
const screenshotUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 },
});

// All registration admin routes protected by validateToken
router.get('/', validateToken, sportsMasterClassRegistrationController.getAllRegistrations);
router.get('/summary', validateToken, sportsMasterClassRegistrationController.getRegistrationSummary);
router.get('/attendance-overrides', validateToken, sportsMasterClassRegistrationController.getMasterClassAttendanceOverrides);
router.get('/:id/processing', validateToken, sportsMasterClassRegistrationController.getPaymentProcessing);
router.get('/:id/screenshot', validateTokenOnlyJwt, sportsMasterClassRegistrationController.getScreenshot);
router.post('/', validateToken, sportsMasterClassRegistrationController.createRegistration);
router.post('/recalculate-all', validateToken, sportsMasterClassRegistrationController.recalculateAllBoosts);
router.post('/:id/recalculate-boost', validateToken, sportsMasterClassRegistrationController.recalculateSingleBoost);
router.post('/:id/manual-attendance', validateToken, sportsMasterClassRegistrationController.markManualAttendance);
router.post('/:id/revert-manual-attendance', validateToken, sportsMasterClassRegistrationController.revertManualAttendance);
router.post('/:id/retry-ocr', validateToken, sportsMasterClassRegistrationController.retryOcr);
router.post('/:id/retry-drive-upload', validateToken, sportsMasterClassRegistrationController.retryDriveUpload);
router.post('/:id/replace-screenshot', validateToken, screenshotUpload.single('screenshot'), sportsMasterClassRegistrationController.replaceScreenshot);
router.post('/:id/flag-safe', validateToken, sportsMasterClassRegistrationController.flagSafe);

module.exports = router;
