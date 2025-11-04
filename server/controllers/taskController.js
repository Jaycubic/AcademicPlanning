// server/controllers/taskController.js
const { Op, fn, col } = require('sequelize');
const sequelize = require('../config/connection');
const Task = require('../models/Task');
const TaskComment = require('../models/TaskComment');
const User = require('../models/User');
const redis = require('redis');
const { google } = require('googleapis');
const { getIo } = require('../socket');
require('dotenv').config();

// Reuse from authController patterns
const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});
redisClient.on('error', (err) => console.error('Redis Client Error:', err));
redisClient.connect().catch(console.error);

// Google OAuth2 setup (reuse from authController)
const oAuth2Client = new google.auth.OAuth2(
  process.env.GOOGLE_CLIENT_ID,
  process.env.GOOGLE_CLIENT_SECRET,
  process.env.GOOGLE_REDIRECT_URI
);

// Nodemailer transporter setup (reuse from authController)
const nodemailer = require('nodemailer');
const transporter = nodemailer.createTransport({
  host: 'smtp.gmail.com',
  port: 587,
  secure: false,
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS,
  },
});

// Google Calendar service
const calendar = google.calendar({ version: 'v3', auth: oAuth2Client });

// Helper: Get central refresh token
async function getCentralRefreshToken() {
  const sql = `SELECT refresh_token FROM app.users WHERE email = :email AND refresh_token IS NOT NULL ORDER BY id DESC LIMIT 1`;
  const replacements = { email: "jofrey.joseph@flame.edu.in" };
  try {
    const rows = await sequelize.query(sql, { replacements, type: require('sequelize').QueryTypes.SELECT });
    if (rows.length === 0) {
      console.error('No user found with refresh_token for central email');
      return null;
    }
    return rows[0].refresh_token;
  } catch (error) {
    console.error('Error querying for refresh_token:', error);
    return null;
  }
}

// Helper: Send email notification
const sendTaskEmail = async (to, subject, html) => {
  try {
    await transporter.sendMail({
      from: `"Task Management System" <${process.env.EMAIL_USER}>`,
      to,
      subject,
      html,
    });
    return true;
  } catch (error) {
    console.error('❌ Email sending error:', error);
    return false;
  }
};

// Helper: Add event to Google Calendar using central token
const addToGoogleCalendar = async (assigneeEmail, taskTitle, startDate, endDate, description = '') => {
  try {
    const centralRefreshToken = await getCentralRefreshToken();
    if (!centralRefreshToken) {
      console.error('No central refresh token found');
      return false;
    }

    // Set credentials with central refresh token
    oAuth2Client.setCredentials({ refresh_token: centralRefreshToken });

    // Refresh access token if needed (assuming it's always refreshed)
    const { token } = await oAuth2Client.getAccessToken();
    oAuth2Client.setCredentials({ access_token: token });

    const event = {
      summary: taskTitle,
      description,
      start: { date: startDate },
      end: { date: endDate },
      reminders: { useDefault: false, overrides: [{ method: 'email', minutes: 24 * 60 }, { method: 'popup', minutes: 10 }] },
    };

    // Insert into assignee's calendar using central auth (assumes permissions)
    await calendar.events.insert({ 
      calendarId: assigneeEmail, 
      resource: event 
    });
    return true;
  } catch (error) {
    console.error('❌ Google Calendar error:', error);
    return false;
  }
};

// Helper: Invalidate and refresh cache
const invalidateTaskCache = async () => {
  await redisClient.del('allTasksCount');
  await redisClient.del('taskStats:*');
  // Clear paginated caches if any
  const keys = await redisClient.keys('tasks:page:*');
  if (keys.length > 0) {
    await redisClient.del(keys);
  }
  console.log('Task caches invalidated');
};

// Helper: Get task statistics (cached)
const getTaskStats = async () => {
  const cacheKey = 'taskStats:global';
  let stats = await redisClient.get(cacheKey);
  if (stats) {
    return JSON.parse(stats);
  }

  const statsData = await Task.findAll({
    attributes: [
      'status',
      [fn('COUNT', col('id')), 'count'],
    ],
    where: { status: { [Op.in]: ['assigned', 'in_progress', 'pending_review', 'completed', 'rejected_redo'] } },
    group: ['status'],
    raw: true,
  });

  // Aggregate
  const aggregated = {
    total: 0,
    assigned: 0,
    in_progress: 0,
    pending_review: 0,
    completed: 0,
    rejected_redo: 0,
    overdue: 0, // Calculate overdue
  };

  statsData.forEach(row => {
    aggregated.total += parseInt(row.count);
    switch (row.status) {
      case 'assigned': aggregated.assigned = parseInt(row.count); break;
      case 'in_progress': aggregated.in_progress = parseInt(row.count); break;
      case 'pending_review': aggregated.pending_review = parseInt(row.count); break;
      case 'completed': aggregated.completed = parseInt(row.count); break;
      case 'rejected_redo': aggregated.rejected_redo = parseInt(row.count); break;
    }
  });

  // Overdue count
  const overdueCount = await Task.count({
    where: {
      end_date: { [Op.lt]: new Date() },
      status: { [Op.notIn]: ['completed'] },
    },
  });
  aggregated.overdue = overdueCount;

  await redisClient.set(cacheKey, JSON.stringify(aggregated), { EX: 300 }); // 5 min cache
  return aggregated;
};

// Helper: Enrich tasks with assignee name
const enrichTasksWithAssigneeName = async (tasks) => {
  const enriched = tasks.map(async (task) => {
    if (task.assignee_id) {
      const assignee = await User.findByPk(task.assignee_id, { attributes: ['username'] });
      return { ...task, assignee_name: assignee ? assignee.username : 'Unknown' };
    }
    return task;
  });
  return Promise.all(enriched);
};

const taskController = {
  async getSearchAssignees(req, res) {
    try {
      const { query } = req.query;
      if (!query) {
        return res.status(400).json({ message: 'Search query is required to find assignees' });
      }
      const sql = `
        SELECT id, username, email 
        FROM app.users 
        WHERE username ILIKE :query 
        AND is_active = true
        LIMIT 10
      `;
      const replacements = { query: `%${query}%` };
      const users = await sequelize.query(sql, { 
        replacements, 
        type: require('sequelize').QueryTypes.SELECT 
      });
      res.json(users);
    } catch (error) {
      console.error('Error searching assignees:', error);
      res.status(500).json({ message: 'Failed to search for assignees. Please try again later.' });
    }
  },

  async getAllTasks(req, res) {
    try {
      const page = parseInt(req.query.page) || 1;
      const limit = parseInt(req.query.limit) || 50;
      const offset = (page - 1) * limit;
      const search = req.query.search || '';
      const assigneeEmail = req.query.assignee_email || ''; // Optional filter for dashboard
      const status = req.query.status || ''; // Optional filter
      const sortField = req.query.sortField || 'created_at';
      const sortDir = req.query.sortDir || 'DESC';

      // Build filters
      const filters = {};

      if (search) {
        filters[Op.or] = [
          { title: { [Op.iLike]: `%${search}%` } },
          { description: { [Op.iLike]: `%${search}%` } },
          { assignee_email: { [Op.iLike]: `%${search}%` } },
        ];
      }

      if (assigneeEmail) {
        filters.assignee_email = assigneeEmail;
      }

      if (status) {
        filters.status = status;
      }

      const order = [[sortField, sortDir]];

      const cacheKey = `tasks:page:${page}:${limit}:${assigneeEmail || 'all'}:${status || 'all'}`;
      let cachedData = await redisClient.get(cacheKey);
      let total;

      if (cachedData && !search) { // Cache only if no search
        const parsed = JSON.parse(cachedData);
        total = parsed.total;
        const data = parsed.data;
        res.json({
          data,
          total,
          page,
          pages: Math.ceil(total / limit),
          stats: await getTaskStats(), // Always include global stats
        });
      } else {
        const { count, rows } = await Task.findAndCountAll({
          where: filters,
          limit,
          offset,
          order,
          // Removed include due to no associations; fetch comments separately if needed
          raw: true,
        });

        // Enrich with assignee name
        const enrichedRows = await enrichTasksWithAssigneeName(rows);

        total = count;
        await redisClient.set(cacheKey, JSON.stringify({ data: enrichedRows, total }), { EX: 300 }); // 5 min cache

        res.json({
          data: enrichedRows,
          total,
          page,
          pages: Math.ceil(total / limit),
          stats: await getTaskStats(),
        });
      }
    } catch (error) {
      console.error('Error fetching tasks:', error);
      res.status(500).json({ message: 'Failed to fetch tasks. Please try refreshing the page.' });
    }
  },

  async createTask(req, res) {
    try {
      const { title, description, start_date, end_date, assignee_id } = req.body;
      const allocator_id = req.user.userId; // From middleware

      if (!title || !assignee_id || !start_date || !end_date) {
        return res.status(400).json({ message: 'Please provide title, assignee, start date, and end date to create the task.' });
      }

      const assignee = await User.findByPk(assignee_id);
      if (!assignee) {
        return res.status(404).json({ message: 'Selected assignee not found. Please choose a valid user.' });
      }

      const task = await Task.create({
        title,
        description,
        start_date,
        end_date,
        allocator_id,
        assignee_id,
        assignee_email: assignee.email,
        status: 'assigned',
      });

      // Notify assignee
      const emailSent = await sendTaskEmail(
        assignee.email,
        `New Task Assigned: ${title}`,
        `
          <h2>New Task: ${title}</h2>
          <p><strong>Description:</strong> ${description || 'N/A'}</p>
          <p><strong>Start Date:</strong> ${start_date}</p>
          <p><strong>End Date:</strong> ${end_date}</p>
          <p><strong>Status:</strong> Assigned</p>
          <p>Please check the dashboard for details.</p>
        `
      );

      const calendarAdded = await addToGoogleCalendar(assignee.email, title, start_date, end_date, description);

      if (!emailSent || !calendarAdded) {
        console.error('Notification failed for task:', task.id);
      }

      await invalidateTaskCache();

      // Emit via socket for real-time
      const io = getIo();
      io.emit('task_created', task);

      res.status(201).json({ message: 'Task created successfully and assignee notified via email and calendar.' , task });
    } catch (error) {
      console.error('Error creating task:', error);
      res.status(500).json({ message: 'Failed to create task. Please check your input and try again.' });
    }
  },

  async getTaskById(req, res) {
    try {
      const { id } = req.params;
      const task = await Task.findByPk(id);
      if (!task) {
        return res.status(404).json({ message: 'Task not found. It may have been deleted.' });
      }

      // Fetch comments manually
      const comments = await TaskComment.findAll({
        where: { task_id: id },
        order: [['created_at', 'ASC']],
      });

      // Enrich with assignee name
      let enrichedTask = task.toJSON();
      if (task.assignee_id) {
        const assignee = await User.findByPk(task.assignee_id, { attributes: ['username'] });
        enrichedTask.assignee_name = assignee ? assignee.username : 'Unknown';
      }

      res.json({ ...enrichedTask, comments });
    } catch (error) {
      console.error('Error fetching task:', error);
      res.status(500).json({ message: 'Failed to fetch task details. Please try again.' });
    }
  },

  async updateTaskStatus(req, res) {
    try {
      const { id } = req.params;
      const { status } = req.body;
      const userId = req.user.userId;
      const currentUserEmail = req.user.email;

      const task = await Task.findByPk(id);
      if (!task) {
        return res.status(404).json({ message: 'Task not found. It may have been deleted.' });
      }

      // Check if user is assignee or allocator
      const isAssignee = task.assignee_email === currentUserEmail;
      const isAllocator = task.allocator_id === userId;

      if (!isAssignee && !isAllocator) {
        return res.status(403).json({ message: 'You do not have permission to update this task.' });
      }

      // Assignee-specific statuses
      if (['in_progress', 'pending_review'].includes(status) && !isAssignee) {
        return res.status(403).json({ 
          message: 'As the task allocator, you cannot update to assignee-only statuses (In Progress or Pending Review). Only the assignee can mark these.' 
        });
      }

      // Allocator-specific statuses
      if (['completed', 'rejected_redo'].includes(status) && !isAllocator) {
        return res.status(403).json({ 
          message: 'Only the task allocator can approve (Completed) or reject (Rejected/Redo) tasks. Please submit your work for review first.' 
        });
      }

      let notifyAllocator = false;
      let notifyAssignee = false;
      let newStatus = status;
      let updateMessage = '';

      if (status === 'completed' && isAssignee) {
        notifyAllocator = true;
        newStatus = 'pending_review';
        updateMessage = 'Task submitted for review. Allocator will be notified.';
      } else if (status === 'rejected_redo' && isAllocator) {
        notifyAssignee = true;
        newStatus = 'rejected_redo';
        updateMessage = 'Task rejected for redo. Assignee has been notified.';
      } else if (status === 'completed' && isAllocator) {
        updateMessage = 'Task approved and marked as completed.';
      } else if (status === 'in_progress' && isAssignee) {
        updateMessage = 'Task marked as in progress.';
      } else if (status === 'pending_review' && isAssignee) {
        updateMessage = 'Task marked as pending review.';
      }

      await task.update({ status: newStatus, updated_at: new Date() });

      // Notifications
      if (notifyAllocator) {
        const allocator = await User.findByPk(task.allocator_id, { attributes: ['email'] });
        await sendTaskEmail(
          allocator.email,
          `Task Ready for Review: ${task.title}`,
          `<p>Task "${task.title}" is pending your review from ${currentUserEmail}.</p>`
        );
      }
      if (notifyAssignee) {
        await sendTaskEmail(
          task.assignee_email,
          `Task Needs Redo: ${task.title}`,
          `<p>Task "${task.title}" has been rejected for redo. Please review the comments and update.</p>`
        );
      }

      await invalidateTaskCache();

      // Emit via socket for real-time
      const io = getIo();
      io.emit('task_updated', { ...task.toJSON(), status: newStatus });

      res.json({ 
        message: updateMessage || `Status updated to ${newStatus.replace('_', ' ')} successfully.`,
        task: { ...task.toJSON(), status: newStatus } 
      });
    } catch (error) {
      console.error('Error updating task status:', error);
      res.status(500).json({ message: 'Failed to update task status. Please try again.' });
    }
  },

  async addComment(req, res) {
    try {
      const { id } = req.params;
      const { comment } = req.body;
      const commenter_id = req.user.userId;
      const commenter_email = req.user.email;

      if (!comment || comment.trim().length < 3) {
        return res.status(400).json({ message: 'Comment must be at least 3 characters long.' });
      }

      const task = await Task.findByPk(id);
      if (!task) {
        return res.status(404).json({ message: 'Task not found.' });
      }

      // Only allocator can comment
      if (task.allocator_id !== commenter_id) {
        return res.status(403).json({ message: 'Only the task allocator can add comments.' });
      }

      const taskComment = await TaskComment.create({
        task_id: id,
        commenter_id,
        comment: comment.trim(),
      });

      // If comment implies redo, update status
      const lowerComment = comment.toLowerCase();
      if (lowerComment.includes('redo') || lowerComment.includes('reject')) {
        await task.update({ status: 'rejected_redo', updated_at: new Date() });
        await sendTaskEmail(
          task.assignee_email,
          `Feedback on Task: ${task.title}`,
          `
            <h2>New Feedback from Allocator</h2>
            <p>${comment}</p>
            <p>The task status has been updated to "Rejected/Redo". Please review and update accordingly.</p>
          `
        );
        res.status(201).json({ 
          message: 'Comment added and task status updated to Rejected/Redo. Assignee notified.',
          comment: taskComment 
        });
      } else {
        await sendTaskEmail(
          task.assignee_email,
          `Comment on Task: ${task.title}`,
          `
            <h2>New Comment from Allocator</h2>
            <p>${comment}</p>
          `
        );
        res.status(201).json({ 
          message: 'Comment added successfully. Assignee notified via email.',
          comment: taskComment 
        });
      }

      await invalidateTaskCache();

      // Emit via socket for real-time
      const io = getIo();
      io.emit('task_updated', task);

    } catch (error) {
      console.error('Error adding comment:', error);
      res.status(500).json({ message: 'Failed to add comment. Please try again.' });
    }
  },

  async getDashboard(req, res) {
    try {
      const userId = req.user.userId;
      const currentUser = await User.findByPk(userId);
      if (!currentUser) {
        return res.status(404).json({ message: 'User not found. Please log in again.' });
      }
      const userEmail = currentUser.email;
      const stats = await getTaskStats();

      // Determine if user is allocator
      const isAllocator = currentUser.role === 'allocator';
      const where = isAllocator ? {} : { assignee_email: userEmail };

      // Fetch user-specific tasks, ordered by created_at DESC for recent
      const userTasks = await Task.findAll({
        where,
        order: [['created_at', 'DESC']],
        limit: 200, // Increased limit for better coverage in tasksByStatus
      });

      const enrichedUserTasks = await enrichTasksWithAssigneeName(userTasks);

      // Group tasks by status for pie modal
      const tasksByStatus = enrichedUserTasks.reduce((acc, task) => {
        acc[task.status] = acc[task.status] || [];
        acc[task.status].push(task);
        return acc;
      }, {});

      // Overdue for user
      const overdueUser = enrichedUserTasks.filter(t => new Date(t.end_date) < new Date() && t.status !== 'completed').length;

      res.json({
        globalStats: stats,
        userStats: {
          totalAssigned: enrichedUserTasks.length,
          overdue: overdueUser,
          byStatus: {
            assigned: enrichedUserTasks.filter(t => t.status === 'assigned').length,
            in_progress: enrichedUserTasks.filter(t => t.status === 'in_progress').length,
            pending_review: enrichedUserTasks.filter(t => t.status === 'pending_review').length,
            completed: enrichedUserTasks.filter(t => t.status === 'completed').length,
            rejected_redo: enrichedUserTasks.filter(t => t.status === 'rejected_redo').length,
          },
        },
        recentTasks: enrichedUserTasks.slice(0, 10),
        tasksByStatus,
      });
    } catch (error) {
      console.error('Error fetching dashboard:', error);
      res.status(500).json({ message: 'Failed to load dashboard. Please refresh and try again.' });
    }
  },

  async deleteTask(req, res) {
    try {
      const { id } = req.params;
      const allocator_id = req.user.userId;

      const task = await Task.findByPk(id);
      if (!task) {
        return res.status(404).json({ message: 'Task not found.' });
      }
      if (task.allocator_id !== allocator_id) {
        return res.status(403).json({ message: 'Only the task allocator can delete this task.' });
      }

      await task.destroy();
      await invalidateTaskCache();

      // Emit via socket for real-time
      const io = getIo();
      io.emit('task_deleted', id);

      res.json({ message: 'Task deleted successfully.' });
    } catch (error) {
      console.error('Error deleting task:', error);
      res.status(500).json({ message: 'Failed to delete task. Please try again.' });
    }
  },

  async updateTask(req, res) {
    try {
      const { id } = req.params;
      const updates = req.body;
      const allocator_id = req.user.userId;

      const task = await Task.findByPk(id);
      if (!task) {
        return res.status(404).json({ message: 'Task not found.' });
      }
      if (task.allocator_id !== allocator_id) {
        return res.status(403).json({ message: 'Only the task allocator can update task details.' });
      }

      // Prevent updating assignee or status here; use specific methods
      const allowedUpdates = ['title', 'description', 'start_date', 'end_date'];
      const validUpdates = {};
      for (const key of allowedUpdates) {
        if (updates[key] !== undefined) validUpdates[key] = updates[key];
      }

      if (Object.keys(validUpdates).length === 0) {
        return res.status(400).json({ message: 'No valid updates provided.' });
      }

      await task.update({ ...validUpdates, updated_at: new Date() });

      // If dates changed, update calendar
      if (updates.start_date || updates.end_date) {
        await addToGoogleCalendar(task.assignee_email, task.title, task.start_date, task.end_date, task.description);
      }

      await invalidateTaskCache();

      // Emit via socket for real-time
      const io = getIo();
      io.emit('task_updated', task);

      res.json({ message: 'Task updated successfully.', task });
    } catch (error) {
      console.error('Error updating task:', error);
      res.status(500).json({ message: 'Failed to update task. Please try again.' });
    }
  },
};

module.exports = taskController;