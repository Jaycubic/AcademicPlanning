// server/routes/hodRoutes.js
const express = require('express');
const router = express.Router();
const hodController = require('../controllers/hodController');
const { validateToken } = require('../../../middleware/auth');

// HOD management routes
router.get('/', validateToken, hodController.getAllHods);
router.get('/unique', validateToken, hodController.getUnique);
router.post('/', validateToken, hodController.createHod);
router.get('/:id', validateToken, hodController.getHodById);
router.put('/:id', validateToken, hodController.updateHod);
router.delete('/:id', validateToken, hodController.deleteHod);

module.exports = router;