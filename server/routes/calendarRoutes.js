const express = require('express');
const router = express.Router();
const calendarController = require('../controllers/calendarController');

// Get all events and holidays
router.get('/', calendarController.getAll);

// Create new event or holiday
router.post('/', calendarController.create);

// Update event or holiday
router.put('/:id', calendarController.update);

// Delete event or holiday
router.delete('/:id', calendarController.delete);

module.exports = router;
