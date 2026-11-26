// routes/facultyActivationRoutes.js
const express = require('express');
const router = express.Router();
const facultyActivationController = require('../controllers/facultyActivationController');
const { validateToken } = require('../../../middleware/auth');

// Faculty activation/deactivation routes
router.post('/activate/:id', validateToken, facultyActivationController.activateFaculty);
router.post('/deactivate/:id', validateToken, facultyActivationController.deactivateFaculty);
router.post('/activate', validateToken, facultyActivationController.activateBulk);
router.post('/deactivate', validateToken, facultyActivationController.deactivateBulk);
router.post('/reset/:id', validateToken, facultyActivationController.resetFaculty);
router.post('/reset', validateToken, facultyActivationController.resetBulk);

module.exports = router;