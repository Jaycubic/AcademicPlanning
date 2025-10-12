// server/routes/annexureRoutes.js
const express = require('express');
const router = express.Router();
const annexureController = require('../controllers/annexureController');
const { validateToken, requireAdmin } = require('../middleware/auth');

// Annexure management routes
router.get('/', validateToken, annexureController.getAllAnnexure);
router.get('/unique', validateToken, annexureController.getUnique);
router.post('/', validateToken, annexureController.createAnnexure);
router.get('/:id', validateToken, annexureController.getAnnexureById);
router.put('/:id', validateToken, annexureController.updateAnnexure);
router.delete('/:id', validateToken, annexureController.deleteAnnexure);
router.post('/import', validateToken, annexureController.importFromSheet);

module.exports = router;