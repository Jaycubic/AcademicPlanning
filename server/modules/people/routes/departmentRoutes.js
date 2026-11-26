// server/routes/departmentRoutes.js
const express = require('express');
const router = express.Router();
const departmentController = require('../controllers/departmentController');
const { validateToken } = require('../../../middleware/auth');

// Department management routes
router.get('/', validateToken, departmentController.getAllDepartments);
router.get('/unique', validateToken, departmentController.getUnique);
router.post('/', validateToken, departmentController.createDepartment);
router.get('/:id', validateToken, departmentController.getDepartmentById);
router.put('/:id', validateToken, departmentController.updateDepartment);
router.delete('/:id', validateToken, departmentController.deleteDepartment);

module.exports = router;