// routes/calendarRoutes.js
const express = require('express');
const router = express.Router();
const { validateToken } = require('../../../middleware/auth');

const calendarController = require('../controllers/calendarController');

// Get all events and holidays
router.get('/', validateToken, calendarController.getAll);

// Create new event or holiday
router.post('/', validateToken, calendarController.create);

// Update event or holiday
router.put('/:id', validateToken, calendarController.update);

// Delete event or holiday
router.delete('/:id', validateToken, calendarController.delete);

module.exports = router;
