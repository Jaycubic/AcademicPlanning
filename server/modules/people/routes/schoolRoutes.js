// server/routes/schoolRoutes.js
const express = require('express');
const router = express.Router();
const schoolController = require('../controllers/schoolController');
const { validateToken } = require('../../../middleware/auth');

// School management routes
router.get('/', validateToken, schoolController.getAllSchools);
router.get('/unique', validateToken, schoolController.getUnique);
router.post('/', validateToken, schoolController.createSchool);
router.get('/:id', validateToken, schoolController.getSchoolById);
router.put('/:id', validateToken, schoolController.updateSchool);
router.delete('/:id', validateToken, schoolController.deleteSchool);
router.post('/import-sdah', validateToken, schoolController.importSDAHFromSheet);

module.exports = router;