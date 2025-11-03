// server/routes/taskRoutes.js
const express = require('express');
const router = express.Router();
const taskController = require('../controllers/taskController');
const { validateToken } = require('../middleware/auth');

// Task management routes
router.get('/', validateToken, taskController.getAllTasks);
router.post('/', validateToken, taskController.createTask);
router.get('/:id', validateToken, taskController.getTaskById);
router.put('/:id', validateToken, taskController.updateTask);
router.delete('/:id', validateToken, taskController.deleteTask);
router.put('/:id/status', validateToken, taskController.updateTaskStatus);
router.post('/:id/comments', validateToken, taskController.addComment);
router.get('/dashboard', validateToken, taskController.getDashboard);

module.exports = router;