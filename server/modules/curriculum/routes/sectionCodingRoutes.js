// server/routes/sectionCodingRoutes.js
const express = require('express');
const router = express.Router();
const sectionCodingController = require('../controllers/sectionCodingController');
const { validateToken } = require('../../../middleware/auth');

// Section coding management routes
router.get('/', validateToken, sectionCodingController.getAllSectionCodings);
router.post('/', validateToken, sectionCodingController.createSectionCoding);
router.get('/:id', validateToken, sectionCodingController.getSectionCodingById);
router.put('/:id', validateToken, sectionCodingController.updateSectionCoding);
router.delete('/:id', validateToken, sectionCodingController.deleteSectionCoding);

module.exports = router;