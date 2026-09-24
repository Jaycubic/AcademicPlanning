// server/routes/sportsMasterClassRegistrationRoutes.js
const express = require('express');
const router = express.Router();
const sportsMasterClassRegistrationController = require('../controllers/sportsMasterClassRegistrationController');
const { validateToken } = require('../middleware/auth');

// All registration admin routes protected by validateToken
router.get('/', validateToken, sportsMasterClassRegistrationController.getAllRegistrations);
router.get('/summary', validateToken, sportsMasterClassRegistrationController.getRegistrationSummary);
router.post('/', validateToken, sportsMasterClassRegistrationController.createRegistration);
router.post('/recalculate-all', validateToken, sportsMasterClassRegistrationController.recalculateAllBoosts);
router.post('/:id/recalculate-boost', validateToken, sportsMasterClassRegistrationController.recalculateSingleBoost);

module.exports = router;
