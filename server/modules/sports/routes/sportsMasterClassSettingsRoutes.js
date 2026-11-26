// server/routes/sportsMasterClassSettingsRoutes.js
const express = require('express');
const router = express.Router();
const sportsMasterClassSettingsController = require('../controllers/sportsMasterClassSettingsController');
const { validateToken } = require('../../../middleware/auth');

// All settings routes protected by validateToken
router.get('/', validateToken, sportsMasterClassSettingsController.getSettings);
router.put('/', validateToken, sportsMasterClassSettingsController.updateSettings);
router.patch('/emergency', validateToken, sportsMasterClassSettingsController.toggleEmergencyOverride);

module.exports = router;
