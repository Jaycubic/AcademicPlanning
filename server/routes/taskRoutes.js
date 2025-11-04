// server/routes/taskRoutes.js
const express = require('express');
const router = express.Router();
const taskController = require('../controllers/taskController');
const { validateToken } = require('../middleware/auth');

// Task management routes - Specific routes before parameterized ones
router.get('/', validateToken, taskController.getAllTasks);
router.get('/dashboard', validateToken, taskController.getDashboard);
router.get('/search-assignees', validateToken, taskController.getSearchAssignees);
router.post('/', validateToken, taskController.createTask);
router.get('/:id', validateToken, taskController.getTaskById);
router.put('/:id', validateToken, taskController.updateTask);
router.delete('/:id', validateToken, taskController.deleteTask);
router.put('/:id/status', validateToken, taskController.updateTaskStatus);
router.post('/:id/comments', validateToken, taskController.addComment);

module.exports = router;