// server/routes/negativeCourseRoutes.js
const express = require('express');
const router = express.Router();
const negativeCourseController = require('../controllers/negativeCourseController');

// Standard CRUD
router.get('/', negativeCourseController.getAllNegativeCourses);
router.get('/unique', negativeCourseController.getUnique);
router.post('/', negativeCourseController.create);
router.put('/:id', negativeCourseController.update);
router.delete('/:id', negativeCourseController.delete);

// Import Trigger
router.post('/import', negativeCourseController.importFromSheet);

module.exports = router;
