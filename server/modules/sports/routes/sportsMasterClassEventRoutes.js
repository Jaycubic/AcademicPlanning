// server/routes/sportsMasterClassEventRoutes.js
const express = require('express');
const router = express.Router();
const sportsMasterClassEventController = require('../controllers/sportsMasterClassEventController');
const { validateToken } = require('../../../middleware/auth');

// All event admin management routes protected by validateToken
router.post('/', validateToken, sportsMasterClassEventController.createEvent);
router.get('/', validateToken, sportsMasterClassEventController.getAllEvents);
router.get('/:event_uid', validateToken, sportsMasterClassEventController.getEventByUid);
router.put('/:event_uid', validateToken, sportsMasterClassEventController.updateEvent);
router.patch('/:event_uid/status', validateToken, sportsMasterClassEventController.updateEventStatus);
router.post('/:event_uid/recalculate-boosts', validateToken, sportsMasterClassEventController.recalculateEventBoosts);

module.exports = router;
