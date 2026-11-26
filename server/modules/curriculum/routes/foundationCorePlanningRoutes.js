// server/routes/foundationCorePlanningRoutes.js
const express = require('express');
const router = express.Router();
const foundationCorePlanningController = require('../controllers/foundationCorePlanningController');
const { validateToken } = require('../../../middleware/auth');

// Foundation Core Planning management routes
router.get('/', validateToken, foundationCorePlanningController.getAllFoundationCorePlanning);
router.get('/unique', validateToken, foundationCorePlanningController.getUnique);
router.post('/', validateToken, foundationCorePlanningController.createFoundationCorePlanning);
router.get('/:id', validateToken, foundationCorePlanningController.getFoundationCorePlanningById);
router.put('/:id', validateToken, foundationCorePlanningController.updateFoundationCorePlanning);
router.delete('/:id', validateToken, foundationCorePlanningController.deleteFoundationCorePlanning);
router.post('/import', validateToken, foundationCorePlanningController.importFromSheet);

module.exports = router;