const express = require('express');
const router = express.Router();
const SpecsCoursePreqController = require('../controllers/SpecsCoursePreqController');
const { validateToken } = require('../../../middleware/auth');

router.get('/', validateToken, SpecsCoursePreqController.getPrereqs);
router.put('/:id', validateToken, SpecsCoursePreqController.updatePrereq);
router.post('/import', validateToken, SpecsCoursePreqController.importFromSheet);

module.exports = router;
