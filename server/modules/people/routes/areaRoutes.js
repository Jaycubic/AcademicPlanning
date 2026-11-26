// server/routes/areaRoutes.js
const express = require('express');
const router = express.Router();
const areaController = require('../controllers/areaController');
const { validateToken } = require('../../../middleware/auth');

// Area management routes
router.get('/', validateToken, areaController.getAllAreas);
router.get('/unique', validateToken, areaController.getUnique);
router.post('/', validateToken, areaController.createArea);
router.get('/:id', validateToken, areaController.getAreaById);
router.put('/:id', validateToken, areaController.updateArea);
router.delete('/:id', validateToken, areaController.deleteArea);

module.exports = router;