// server/routes/negativeCourseRoutes.js
const express = require('express');
const router = express.Router();
const negativeCourseController = require('../controllers/negativeCourseController');
const { validateToken } = require('../../../middleware/auth');

// Standard CRUD
router.get('/', validateToken, negativeCourseController.getAllNegativeCourses);
router.get('/unique', validateToken, negativeCourseController.getUnique);
router.post('/', validateToken, negativeCourseController.create);
router.put('/:id', validateToken, negativeCourseController.update);
router.delete('/:id', validateToken, negativeCourseController.delete);

// Import Trigger
router.post('/import', validateToken, negativeCourseController.importFromSheet);

module.exports = router;