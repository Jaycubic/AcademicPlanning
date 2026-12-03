// routes/authRoutes.js
const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');
const { validateToken, requireAdmin } = require('../../../middleware/auth');
const { strictLimiter, authenticatorLimiter } = require('../../../middleware/rateLimiter');

// Auth routes
router.post('/register', authController.register);
router.post('/login', authController.login);
router.post('/verify-code', authController.verifyCode);
router.post('/resend-verification-code', strictLimiter, authController.resendVerificationCode);
router.post('/verify-2fa', authController.verify2FA);

// Admin only: authenticator app as the fallback when the emailed code cannot be used.
router.post('/verify-authenticator', authenticatorLimiter, authController.verifyAuthenticatorFallback);
router.get('/authenticator', validateToken, requireAdmin, authController.authenticatorStatus);
router.post('/authenticator/setup', validateToken, requireAdmin, authenticatorLimiter, authController.authenticatorSetup);
router.post('/authenticator/confirm', validateToken, requireAdmin, authController.authenticatorConfirm);
router.post('/refresh', authController.refresh);
router.post('/logout', validateToken, authController.logout);
router.get('/profile', validateToken, authController.getProfile);
router.get('/session', validateToken, authController.getSession);
router.get('/google', authController.googleSignIn);
router.get('/google/callback', authController.googleCallback);

// Forgot Password Routes
router.post('/forgot-password', strictLimiter, authController.forgotPassword);
router.post('/verify-reset-code', authController.verifyResetCode);
router.post('/verify-reset-2fa', authController.verifyReset2FA);
router.post('/reset-password', authController.resetPassword);


module.exports = router;