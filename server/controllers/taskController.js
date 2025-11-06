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
// Central email
const centralEmail = "poams@flame.edu.in";
// Helper: Get refresh token for a given email
async function getRefreshToken(email) {
  const sql = `SELECT refresh_token FROM app.users WHERE email = :email AND refresh_token IS NOT NULL ORDER BY id DESC LIMIT 1`;
  const replacements = { email };
  try {
    const rows = await sequelize.query(sql, { replacements, type: require('sequelize').QueryTypes.SELECT });
    if (rows.length === 0) {
      return null;
    }
    return rows[0].refresh_token;
  } catch (error) {
    console.error('Error querying for refresh_token:', error);
    return null;
  }
}
// Helper: Send email notification (async, non-blocking)
const sendTaskEmail = async (to, subject, html) => {
  // Fire and forget - no await in caller
  transporter.sendMail({
    from: `"Activities Management System" <${process.env.EMAIL_USER}>`,
    to,
    subject,
    html,
  }).catch(error => {
    console.error('❌ Email sending error:', error);
  });
  return true; // Assume success for async
};
// Helper: Sync event to Google Calendar (insert or update)
const syncGoogleCalendar = async (taskId) => {
  (async () => {
    try {
      const task = await Task.findByPk(taskId);
      if (!task) {
        console.error('Task not found for calendar sync:', taskId);
        return;
      }
      const assigneeRefreshToken = await getRefreshToken(task.assignee_email);
      let calendarId, refreshTokenUsed, attendees = [], sendUpdates = null;
      if (assigneeRefreshToken) {
        calendarId = task.assignee_email;
        refreshTokenUsed = assigneeRefreshToken;
        attendees = [];
        sendUpdates = null;
      } else {
        calendarId = centralEmail;
        refreshTokenUsed = await getRefreshToken(centralEmail);
        attendees = [{ email: task.assignee_email }];
        sendUpdates = 'all';
      }
      if (!refreshTokenUsed) {
        console.error('No refresh token available for calendar sync');
        return;
      }
      // Set credentials with the refresh token
      oAuth2Client.setCredentials({ refresh_token: refreshTokenUsed });
      // Refresh access token if needed
      const { token } = await oAuth2Client.getAccessToken();
      oAuth2Client.setCredentials({ access_token: token });
      const event = {
        summary: task.title,
        description: task.description || '',
        start: { date: task.start_date },
        end: { date: task.end_date },
        attendees,
        reminders: { useDefault: false, overrides: [{ method: 'email', minutes: 24 * 60 }, { method: 'popup', minutes: 10 }] },
      };
      let googleEventId;
      if (task.google_event_id) {
        await calendar.events.patch({
          calendarId,
          eventId: task.google_event_id,
          resource: event,
          sendUpdates,
        });
        googleEventId = task.google_event_id;
      } else {
        const inserted = await calendar.events.insert({
          calendarId,
          resource: event,
          sendUpdates,
        });
        googleEventId = inserted.data.id;
      }
      await task.update({ google_event_id: googleEventId, google_calendar_id: calendarId });
    } catch (error) {
      console.error('❌ Google Calendar sync error for task ' + taskId + ':', error);
    }
  })();
};
// Helper: Update calendar event (async, non-blocking)
const updateCalendarEvent = async (taskId, updates) => {
  (async () => {
    try {
      const task = await Task.findByPk(taskId);
      if (!task || !task.google_event_id) return;
      let calendarId = task.google_calendar_id || centralEmail;
      let refreshTokenUsed = await getRefreshToken(calendarId);
      if (!refreshTokenUsed) {
        // Fall back to central
        calendarId = centralEmail;
        refreshTokenUsed = await getRefreshToken(centralEmail);
      }
      if (!refreshTokenUsed) {
        console.error('No refresh token for calendar update');
        return;
      }
      oAuth2Client.setCredentials({ refresh_token: refreshTokenUsed });
      const { token } = await oAuth2Client.getAccessToken();
      oAuth2Client.setCredentials({ access_token: token });
      await calendar.events.patch({
        calendarId,
        eventId: task.google_event_id,
        resource: updates,
        sendUpdates: 'all',
      });
    } catch (error) {
      console.error('❌ Google Calendar update error:', error);
    }
  })();
};
// Helper: Send redo email with all comments
const sendRedoEmail = async (task) => {
  (async () => {
    try {
      const assignee = await User.findByPk(task.assignee_id, { attributes: ['username'] });
      const assigneeName = assignee ? assignee.username : '';
      const comments = await TaskComment.findAll({
        where: { task_id: task.id },
        order: [['created_at', 'DESC']],
      });
      let commentsHtml = '';
      if (comments.length > 0) {
        commentsHtml = '<h3>All Comments:</h3>';
        for (const c of comments) {
          const commenter = await User.findByPk(c.commenter_id, { attributes: ['username'] });
          const commenterName = commenter ? commenter.username : 'Unknown';
          commentsHtml += `<p><strong>${commenterName}</strong>: ${c.comment} <em>(${c.created_at.toLocaleString()})</em></p>`;
        }
      }
      sendTaskEmail(
        task.assignee_email,
        `You Have an Activity to Redo: ${task.title}`,
        `
          <p>Hello ${assigneeName},</p>
          <p>The activity "${task.title}" has been marked for redo.</p>
          ${commentsHtml}
          <p>Please review and update accordingly in the dashboard.</p>
          <p>Best,</p>
          <p>Activities Management System</p>
        `
      );
    } catch (error) {
      console.error('❌ Error preparing redo email:', error);
    }
  })();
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
// Helper: Get recent in-progress activities (global for allocators, user-specific otherwise)
const getRecentInProgress = async (isAllocator, userEmail) => {
  const where = isAllocator ? { status: 'in_progress' } : { status: 'in_progress', assignee_email: userEmail };
  const recentInProgress = await Task.findAll({
    where,
    order: [['created_at', 'DESC']],
    limit: 5,
    raw: true,
  });
  return await enrichTasksWithAssigneeName(recentInProgress);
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
      const cacheKey = `tasks:page:${page}:${limit}:${assigneeEmail || 'all'}:${status || 'all'}:${search || 'no'}`;
      let cachedData = await redisClient.get(cacheKey);
      let total;
      if (cachedData) { // Cache even with search now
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
        const ttl = search ? 60 : 300; // Shorter cache for search
        await redisClient.set(cacheKey, JSON.stringify({ data: enrichedRows, total }), { EX: ttl });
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
        return res.status(400).json({ message: 'Please provide title, assignee, start date, and end date to create the activity.' });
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
      // Check if assignee has refresh token
      const assigneeRefreshToken = await getRefreshToken(assignee.email);
      if (assigneeRefreshToken) {
        // Send SMTP email if direct write
        sendTaskEmail(
          assignee.email,
          `You Have an Upcoming Activity: ${title}`,
          `
            <p>Hello ${assignee.username},</p>
            <p>You have been assigned a new activity: ${title}</p>
            <p><strong>Description:</strong> ${description || 'N/A'}</p>
            <p><strong>Start Date:</strong> ${start_date}</p>
            <p><strong>End Date:</strong> ${end_date}</p>
            <p>Please check the dashboard for more details.</p>
            <p>Best,</p>
            <p>Activities Management System</p>
          `
        );
      }
      syncGoogleCalendar(task.id);
      await invalidateTaskCache();
      // Emit via socket for real-time
      const io = getIo();
      io.emit('activity_created', task);
      // Quick response
      res.status(201).json({ message: 'Activity created successfully.', activity: task });
    } catch (error) {
      console.error('Error creating activity:', error);
      res.status(500).json({ message: 'Failed to create activity. Please check your input and try again.' });
    }
  },
  async getTaskById(req, res) {
    try {
      const { id } = req.params;
      const task = await Task.findByPk(id);
      if (!task) {
        return res.status(404).json({ message: 'Activity not found. It may have been deleted.' });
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
      console.error('Error fetching activity:', error);
      res.status(500).json({ message: 'Failed to fetch activity details. Please try again.' });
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
        return res.status(404).json({ message: 'Activity not found. It may have been deleted.' });
      }
      const isAllocator = task.allocator_id === userId;
      // Non-allocator-specific statuses (in_progress, pending_review): only allow if not allocator
      if (['in_progress', 'pending_review'].includes(status) && isAllocator) {
        return res.status(403).json({
          message: 'As the activity allocator, you cannot update to non-allocator statuses (In Progress or Pending Review).'
        });
      }
      // Allocator-specific statuses (completed, rejected_redo): only allow if allocator
      if (['completed', 'rejected_redo'].includes(status) && !isAllocator) {
        return res.status(403).json({
          message: 'Only the activity allocator can approve (Completed) or reject (Rejected/Redo) activities.'
        });
      }
      let notifyAssignee = false;
      let newStatus = status;
      let updateMessage = '';
      if (status === 'completed' && !isAllocator) {
        newStatus = 'pending_review';
        updateMessage = 'Activity submitted for review.';
      } else if (status === 'rejected_redo' && isAllocator) {
        notifyAssignee = true;
        newStatus = 'rejected_redo';
        updateMessage = 'Activity rejected for redo. Assignee has been notified.';
      } else if (status === 'completed' && isAllocator) {
        updateMessage = 'Activity approved and marked as completed.';
      } else if (status === 'in_progress' && !isAllocator) {
        updateMessage = 'Activity marked as in progress.';
      } else if (status === 'pending_review' && !isAllocator) {
        updateMessage = 'Activity marked as pending review.';
      }
      await task.update({ status: newStatus, updated_at: new Date() });
      // Notifications
      if (notifyAssignee) {
        sendRedoEmail(task);
      }
      // Update calendar on completed
      if (newStatus === 'completed' && task.google_event_id) {
        updateCalendarEvent(task.id, {
          summary: `Completed: ${task.title}`,
          colorId: '8',
        });
      }
      await invalidateTaskCache();
      // Emit via socket for real-time updates across all clients
      const io = getIo();
      const enrichedTask = await enrichTasksWithAssigneeName([task.toJSON()])[0];
      io.emit('activity_updated', { ...enrichedTask, status: newStatus });
      res.json({
        message: updateMessage || `Status updated to ${newStatus.replace('_', ' ')} successfully.`,
        activity: { ...task.toJSON(), status: newStatus }
      });
    } catch (error) {
      console.error('Error updating activity status:', error);
      res.status(500).json({ message: 'Failed to update activity status. Please try again.' });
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
        return res.status(404).json({ message: 'Activity not found.' });
      }
      // Only allocator can comment
      if (task.allocator_id !== commenter_id) {
        return res.status(403).json({ message: 'Only the activity allocator can add comments.' });
      }
      const taskComment = await TaskComment.create({
        task_id: id,
        commenter_id,
        comment: comment.trim(),
      });
      const assignee = await User.findByPk(task.assignee_id, { attributes: ['username'] });
      const assigneeName = assignee ? assignee.username : '';
      // If comment implies redo, update status
      const lowerComment = comment.toLowerCase();
      if (lowerComment.includes('redo') || lowerComment.includes('reject')) {
        await task.update({ status: 'rejected_redo', updated_at: new Date() });
        sendRedoEmail(task);
        res.status(201).json({
          message: 'Comment added and activity status updated to Rejected/Redo. Assignee notified.',
          comment: taskComment
        });
      } else {
        sendTaskEmail(
          task.assignee_email,
          `New Comment on Your Activity: ${task.title}`,
          `
            <p>Hello ${assigneeName},</p>
            <p>A new comment has been added to your activity "${task.title}":</p>
            <p>${comment}</p>
            <p>Please check the dashboard.</p>
            <p>Best,</p>
            <p>Activities Management System</p>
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
      io.emit('activity_updated', task);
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
        limit: 500, // Increased to show more in tasksByStatus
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
      // Recent In Progress tasks: top 5, sorted by created_at DESC
      const recentInProgress = await getRecentInProgress(isAllocator, userEmail);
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
        recentInProgress,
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
        return res.status(404).json({ message: 'Activity not found.' });
      }
      if (task.allocator_id !== allocator_id) {
        return res.status(403).json({ message: 'Only the activity allocator can delete this activity.' });
      }
      await task.destroy();
      await invalidateTaskCache();
      // Emit via socket for real-time
      const io = getIo();
      io.emit('activity_deleted', id);
      res.json({ message: 'Activity deleted successfully.' });
    } catch (error) {
      console.error('Error deleting activity:', error);
      res.status(500).json({ message: 'Failed to delete activity. Please try again.' });
    }
  },
  async updateTask(req, res) {
    try {
      const { id } = req.params;
      const updates = req.body;
      const allocator_id = req.user.userId;
      const task = await Task.findByPk(id);
      if (!task) {
        return res.status(404).json({ message: 'Activity not found.' });
      }
      if (task.allocator_id !== allocator_id) {
        return res.status(403).json({ message: 'Only the activity allocator can update activity details.' });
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
      // If dates, title, or description changed, sync calendar async
      if (updates.start_date || updates.end_date || updates.title || updates.description) {
        syncGoogleCalendar(id);
      }
      await invalidateTaskCache();
      // Emit via socket for real-time
      const io = getIo();
      io.emit('activity_updated', task);
      res.json({ message: 'Activity updated successfully.', activity: task });
    } catch (error) {
      console.error('Error updating activity:', error);
      res.status(500).json({ message: 'Failed to update activity. Please try again.' });
    }
  },
};
module.exports = taskController;