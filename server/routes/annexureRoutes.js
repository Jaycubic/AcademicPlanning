// server/routes/annexureRoutes.js
const express = require('express');
const router = express.Router();
const annexureController = require('../controllers/annexureController');
const { validateToken, requireAdmin } = require('../middleware/auth');

// Annexure management routes
router.get('/', validateToken, requireAdmin, annexureController.getAllAnnexure);
router.get('/unique', validateToken, requireAdmin, annexureController.getUnique);
router.post('/', validateToken, requireAdmin, annexureController.createAnnexure);
router.get('/:id', validateToken, requireAdmin, annexureController.getAnnexureById);
router.put('/:id', validateToken, requireAdmin, annexureController.updateAnnexure);
router.delete('/:id', validateToken, requireAdmin, annexureController.deleteAnnexure);
router.post('/import', validateToken, requireAdmin, annexureController.importFromSheet);

module.exports = router;