// server/controllers/taskController.js (UPDATED - Hybrid calendar sync: direct write to assignee calendars using their refresh tokens when available, fallback to master invitations for those without; added async email on creation; kept IST timezone handling; assumes TaskAssignee model has google_event_id field; Fixed timezone display using Luxon for explicit offsets and correct RRULE UNTIL)
const { Op, fn, col } = require('sequelize');
const sequelize = require('../config/connection');
const Task = require('../models/Task');
const TaskComment = require('../models/TaskComment');
const TaskAssignee = require('../models/TaskAssignee');
const User = require('../models/User');
const redis = require('redis');
const { google } = require('googleapis');
const { getIo } = require('../socket');
const { DateTime } = require('luxon');
require('dotenv').config();
// Reuse from authController patterns
const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});
redisClient.on('error', (err) => console.error('Redis Client Error:', err));
redisClient.connect().catch(console.error);
// Google OAuth2 setup (master account only)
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
// Google Calendar service (master auth only)
const calendar = google.calendar({ version: 'v3', auth: oAuth2Client });
// Master calendar ID
const masterCalendarId = process.env.MASTER_CALENDAR_ID || "poams@flame.edu.in";
// Helper: Get master refresh token (single source)
async function getMasterRefreshToken() {
  const sql = `SELECT refresh_token FROM app.users WHERE email = :email AND refresh_token IS NOT NULL ORDER BY id DESC LIMIT 1`;
  const replacements = { email: masterCalendarId };
  try {
    const rows = await sequelize.query(sql, { replacements, type: require('sequelize').QueryTypes.SELECT });
    if (rows.length === 0) {
      return null;
    }
    return rows[0].refresh_token;
  } catch (error) {
    console.error('Error querying for master refresh_token:', error);
    return null;
  }
}
// Helper: Send email notification to multiple assignees (async, non-blocking)
const sendTaskEmail = async (assigneeEmails, subject, html) => {
  assigneeEmails.forEach(email => {
    transporter.sendMail({
      from: `"Activities Management System" <${process.env.EMAIL_USER}>`,
      to: email,
      subject,
      html,
    }).catch(error => {
      console.error('❌ Email sending error:', error);
    });
  });
  return true; // Assume success for async
};
// Helper: Send creation email (async)
const sendCreationEmail = async (task) => {
  (async () => {
    try {
      const assignees = await task.getAssignees({ attributes: ['email'] });
      const assigneeEmails = assignees.map(a => a.email);
      sendTaskEmail(
        assigneeEmails,
        `New Activity Assigned: ${task.title}`,
        `
          <p>Hello,</p>
          <p>You have been assigned a new activity: "${task.title}"</p>
          <p>Description: ${task.description || 'N/A'}</p>
          <p>Start: ${task.start_date}${task.start_time ? ' at ' + task.start_time : ''}</p>
          <p>End: ${task.end_date}${task.end_time ? ' at ' + task.end_time : ''}</p>
          <p>Please check the dashboard for details.</p>
          <p>Best,</p>
          <p>Activities Management System</p>
        `
      );
    } catch (error) {
      console.error('❌ Error sending creation email:', error);
    }
  })();
};
// Helper: Generate RRULE string from JSON rule (with correct UNTIL in UTC)
function generateRRULE(rule) {
  if (!rule || !rule.frequency) return null;
  let rrule = `RRULE:FREQ=${rule.frequency.toUpperCase()}`;
  if (rule.interval && rule.interval > 1) rrule += `;INTERVAL=${rule.interval}`;
  if (rule.ends === 'after' && rule.count) rrule += `;COUNT=${rule.count}`;
  if (rule.ends === 'until' && rule.until) {
    // Convert local end-of-day in Asia/Kolkata to UTC formatted UNTIL (RFC5545 expects UTC 'Z')
    const untilUtc = DateTime.fromISO(rule.until, { zone: 'Asia/Kolkata' })
      .endOf('day')                // local end of day
      .toUTC()                     // convert to UTC
      .toFormat("yyyyLLdd'T'HHmmss'Z'"); // e.g. 20251108T185959Z
    rrule += `;UNTIL=${untilUtc}`;
  }
  if (rule.frequency === 'weekly' && rule.days && rule.days.length > 0) {
    const byDay = rule.days.map(d => ['SU','MO','TU','WE','TH','FR','SA'][d]).join(',');
    rrule += `;BYDAY=${byDay}`;
  } else if (rule.frequency === 'monthly' && rule.monthlyType === 'ordinal') {
    const ordinals = {1: '1', 2: '2', 3: '3', 4: '4', 5: '-1'};
    const weekdays = {0: 'SU', 1: 'MO', 2: 'TU', 3: 'WE', 4: 'TH', 5: 'FR', 6: 'SA'};
    rrule += `;BYSETPOS=${ordinals[rule.ordinal || 1]};BYDAY=${weekdays[rule.weekday || 1]}`;
  } else if (rule.frequency === 'monthly' && rule.monthlyType === 'day') {
    rrule += `;BYMONTHDAY=${rule.day || 1}`;
  }
  // For yearly, similar to monthly but FREQ=YEARLY; omitted advanced for simplicity
  return rrule;
}
// Helper: Validate date string (YYYY-MM-DD)
function validateDateStr(dateStr) {
  if (!dateStr || typeof dateStr !== 'string') return false;
  const d = new Date(dateStr + 'T00:00:00Z');
  return !isNaN(d.getTime()) && d.toISOString().split('T')[0] === dateStr;
}
// Helper: Create ISO datetime string with IST offset from date and time
// Returns a RFC3339 string with explicit offset, e.g. 2025-11-08T09:00:00+05:30
function createLocalDateTimeISO(dateStr, timeStr) {
  if (!dateStr || !timeStr || typeof timeStr !== 'string') return null;
  // normalise '9:5' -> '09:05'
  const [hRaw, mRaw] = timeStr.split(':');
  if (hRaw === undefined || mRaw === undefined) return null;
  const hours = Number(hRaw);
  const minutes = Number(mRaw);
  if (!Number.isInteger(hours) || !Number.isInteger(minutes)) return null;
  const tz = 'Asia/Kolkata';
  const dt = DateTime.fromObject({
    year: Number(dateStr.split('-')[0]),
    month: Number(dateStr.split('-')[1]),
    day: Number(dateStr.split('-')[2]),
    hour: hours,
    minute: minutes,
    second: 0,
  }, { zone: tz });
  if (!dt.isValid) return null;
  // IMPORTANT: includeOffset true => +05:30 included; suppress milliseconds to keep clean
  return dt.toISO({ suppressMilliseconds: true, includeOffset: true });
}

// Helper: Get next day date string
function nextDay(dateStr) {
  const d = new Date(dateStr + 'T00:00:00');
  if (isNaN(d.getTime())) return dateStr; // Fallback
  d.setDate(d.getDate() + 1);
  return d.toISOString().split('T')[0];
}
// Helper: Build Google Calendar event object
function buildEvent(task, attendeesEmails = []) {
  const event = {
    summary: task.title,
    description: task.description || '',
    reminders: { useDefault: false, overrides: [{ method: 'email', minutes: 24 * 60 }, { method: 'popup', minutes: 10 }] },
  };
  if (attendeesEmails.length > 0) {
    event.attendees = attendeesEmails.map(email => ({ email }));
  }

  const timeZone = 'Asia/Kolkata';
let start, end;

const startISO = task.start_time ? createLocalDateTimeISO(task.start_date, task.start_time) : null;
if (startISO) {
  // dateTime already includes +05:30 offset; include timeZone explicitly as well
  start = { dateTime: startISO, timeZone };
  const endDateStr = task.end_date && validateDateStr(task.end_date) ? task.end_date : task.start_date;
  const endISO = task.end_time ? createLocalDateTimeISO(endDateStr, task.end_time) : null;
  if (endISO) {
    end = { dateTime: endISO, timeZone };
  } else {
    const startDt = DateTime.fromISO(startISO, { zone: timeZone });
    const endDt = startDt.plus({ hours: 1 });
    end = { dateTime: endDt.toISO({ suppressMilliseconds: true, includeOffset: true }), timeZone };
  }
} else {
  // all-day event -> use dates; Google expects end.date to be day AFTER the last day
  start = { date: task.start_date };
  const endDateStr = nextDay(task.end_date ? task.end_date : task.start_date);
  end = { date: endDateStr };
}

event.start = start;
event.end = end;


  // Recurrence
  if (task.is_recurring && task.recurrence_rule) {
    const rule = JSON.parse(task.recurrence_rule);
    const rruleStr = generateRRULE(rule);
    if (rruleStr) event.recurrence = [rruleStr];
  }

  // DEBUG: SEE EXACTLY WHAT GOOGLE RECEIVES
  console.log('EVENT SENT TO GOOGLE:', JSON.stringify({ start, end }, null, 2));

  return event;
}
// ADD THIS HELPER
async function forceUserCalendarTimeZone(auth) {
  try {
    const cal = google.calendar({ version: 'v3', auth });
    const res = await cal.calendars.get({ calendarId: 'primary' });
    if (res.data.timeZone !== 'Asia/Kolkata') {
      await cal.calendars.patch({
        calendarId: 'primary',
        resource: { timeZone: 'Asia/Kolkata' }
      });
      console.log('Forced primary calendar → Asia/Kolkata');
    }
  } catch (e) { /* first-time user, ignore */ }
}
// Helper: Ensure calendar timeZone is Asia/Kolkata (one-time for master)
async function ensureCalendarTimeZone(calendarId, authClient) {
  try {
    const cal = await calendar.calendars.get({ calendarId, auth: authClient });
    if (cal.data.timeZone !== 'Asia/Kolkata') {
      await calendar.calendars.update({ calendarId, resource: { timeZone: 'Asia/Kolkata' }, auth: authClient });
      console.log(`Updated calendar ${calendarId} timeZone to Asia/Kolkata`);
    }
  } catch (error) {
    console.error(`Error ensuring calendar timeZone for ${calendarId}:`, error);
  }
}
// Helper: Sync event to calendars (hybrid: direct to assignees with tokens, invite via master for others)
const syncToCalendars = async (taskId) => {
  (async () => {
    try {
      const task = await Task.findByPk(taskId, {
        include: [{ model: User, as: 'assignees', attributes: ['id', 'email', 'refresh_token'] }],
      });
      if (!task) {
        console.error('Task not found for calendar sync:', taskId);
        return;
      }
      const assignees = task.assignees || [];
      if (assignees.length === 0) return; // No assignees, skip
      // Validate start_date
      if (!validateDateStr(task.start_date)) {
        console.error('Invalid start_date for calendar sync, task:', taskId);
        return;
      }
      const assigneesWithToken = assignees.filter(a => a.refresh_token);
      const assigneesWithoutToken = assignees.filter(a => !a.refresh_token);
      // Direct sync to assignees with tokens
      for (const assignee of assigneesWithToken) {
        try {
          const userOAuth = new google.auth.OAuth2(
            process.env.GOOGLE_CLIENT_ID,
            process.env.GOOGLE_CLIENT_SECRET,
            process.env.GOOGLE_REDIRECT_URI
          );
          userOAuth.setCredentials({ refresh_token: assignee.refresh_token });
          const { token } = await userOAuth.getAccessToken();
          userOAuth.setCredentials({ access_token: token });
          const userCalendar = google.calendar({ version: 'v3', auth: userOAuth });
          await forceUserCalendarTimeZone(userOAuth);
          // Optionally ensure user calendar timeZone, but skip as it's user-controlled
          const event = buildEvent(task, []); // No attendees for direct
          const taskAssignee = await TaskAssignee.findOne({ where: { task_id: taskId, assignee_id: assignee.id } });
          let googleEventId = taskAssignee ? taskAssignee.google_event_id : null;
          if (googleEventId) {
            const patched = await userCalendar.events.patch({
              calendarId: 'primary',
              eventId: googleEventId,
              resource: event,
            });
            console.log(`Direct patch for ${assignee.email}:`, patched.data.start, patched.data.end);
          } else {
            const inserted = await userCalendar.events.insert({
              calendarId: 'primary',
              resource: event,
            });
            googleEventId = inserted.data.id;
            console.log(`Direct insert for ${assignee.email}:`, inserted.data.start, inserted.data.end);
          }
          if (taskAssignee) {
            await taskAssignee.update({ google_event_id: googleEventId });
          }
        } catch (error) {
          console.error(`❌ Direct calendar sync error for assignee ${assignee.email} on task ${taskId}:`, error);
          // Fallback to invite for this assignee
          assigneesWithoutToken.push(assignee);
        }
      }
      // Invite via master for assignees without tokens (or failed direct)
      if (assigneesWithoutToken.length > 0) {
        const refreshToken = await getMasterRefreshToken();
        if (!refreshToken) {
          console.error('No master refresh token available for invite sync');
          return;
        }
        oAuth2Client.setCredentials({ refresh_token: refreshToken });
        const { token } = await oAuth2Client.getAccessToken();
        oAuth2Client.setCredentials({ access_token: token });
        // Ensure master calendar timeZone (one-time-ish)
        await ensureCalendarTimeZone(masterCalendarId, oAuth2Client);
        const attendeesEmails = assigneesWithoutToken.map(a => a.email);
        const event = buildEvent(task, attendeesEmails);
        let googleEventId = task.google_event_id;
      if (googleEventId) {
        const patched = await calendar.events.patch({
          calendarId: masterCalendarId,
          eventId: googleEventId,
          resource: event,
          sendUpdates: 'all',
        });
        console.log('MASTER PATCH RESPONSE:', JSON.stringify(patched.data, null, 2));
      } else {
        const inserted = await calendar.events.insert({
          calendarId: masterCalendarId,
          resource: event,
          sendUpdates: 'all',
        });
        console.log('MASTER INSERT RESPONSE:', JSON.stringify(inserted.data, null, 2));
        googleEventId = inserted.data.id;
      }
        await task.update({ google_event_id: googleEventId, google_calendar_id: masterCalendarId });
      } else if (task.google_event_id) {
        // No invites needed, delete master event if exists
        await deleteMasterCalendarEvent(task.google_event_id);
        await task.update({ google_event_id: null, google_calendar_id: null });
      }
    } catch (error) {
      console.error('❌ Calendar sync error for task ' + taskId + ':', error);
    }
  })();
};
// Helper: Delete master calendar event
async function deleteMasterCalendarEvent(eventId) {
  try {
    const refreshToken = await getMasterRefreshToken();
    if (!refreshToken) return;
    oAuth2Client.setCredentials({ refresh_token: refreshToken });
    const { token } = await oAuth2Client.getAccessToken();
    oAuth2Client.setCredentials({ access_token: token });
    await calendar.events.delete({
      calendarId: masterCalendarId,
      eventId,
      sendUpdates: 'all',
    });
  } catch (error) {
    console.error('❌ Master Google Calendar delete error:', error);
  }
}
// Helper: Update all calendar events (direct and master)
const updateAllCalendarEvents = async (taskId, updates) => {
  (async () => {
    try {
      const task = await Task.findByPk(taskId, {
        include: [{ model: User, as: 'assignees', attributes: ['id', 'refresh_token'] }],
      });
      if (!task) return;
      // Update direct events
      for (const assignee of task.assignees) {
        const taskAssignee = await TaskAssignee.findOne({ where: { task_id: taskId, assignee_id: assignee.id } });
        if (taskAssignee && taskAssignee.google_event_id && assignee.refresh_token) {
          try {
            const userOAuth = new google.auth.OAuth2(
              process.env.GOOGLE_CLIENT_ID,
              process.env.GOOGLE_CLIENT_SECRET,
              process.env.GOOGLE_REDIRECT_URI
            );
            userOAuth.setCredentials({ refresh_token: assignee.refresh_token });
            const { token } = await userOAuth.getAccessToken();
            userOAuth.setCredentials({ access_token: token });
            const userCalendar = google.calendar({ version: 'v3', auth: userOAuth });
            await userCalendar.events.patch({
              calendarId: 'primary',
              eventId: taskAssignee.google_event_id,
              resource: updates,
            });
          } catch (error) {
            console.error(`❌ Direct calendar update error for assignee ${assignee.id} on task ${taskId}:`, error);
          }
        }
      }
      // Update master if exists
      if (task.google_event_id) {
        const refreshToken = await getMasterRefreshToken();
        if (!refreshToken) {
          console.error('No master refresh token for calendar update');
          return;
        }
        oAuth2Client.setCredentials({ refresh_token: refreshToken });
        const { token } = await oAuth2Client.getAccessToken();
        oAuth2Client.setCredentials({ access_token: token });
        await calendar.events.patch({
          calendarId: masterCalendarId,
          eventId: task.google_event_id,
          resource: updates,
          sendUpdates: 'all',
        });
      }
    } catch (error) {
      console.error('❌ Google Calendar update error:', error);
    }
  })();
};
// Helper: Delete all calendar events (direct and master)
const deleteAllCalendarEvents = async (taskId) => {
  (async () => {
    try {
      const task = await Task.findByPk(taskId, {
        include: [{ model: User, as: 'assignees', attributes: ['id', 'refresh_token'] }],
      });
      if (!task) return;
      // Delete direct events
      for (const assignee of task.assignees) {
        const taskAssignee = await TaskAssignee.findOne({ where: { task_id: taskId, assignee_id: assignee.id } });
        if (taskAssignee && taskAssignee.google_event_id && assignee.refresh_token) {
          try {
            const userOAuth = new google.auth.OAuth2(
              process.env.GOOGLE_CLIENT_ID,
              process.env.GOOGLE_CLIENT_SECRET,
              process.env.GOOGLE_REDIRECT_URI
            );
            userOAuth.setCredentials({ refresh_token: assignee.refresh_token });
            const { token } = await userOAuth.getAccessToken();
            userOAuth.setCredentials({ access_token: token });
            const userCalendar = google.calendar({ version: 'v3', auth: userOAuth });
            await userCalendar.events.delete({
              calendarId: 'primary',
              eventId: taskAssignee.google_event_id,
            });
          } catch (error) {
            console.error(`❌ Direct calendar delete error for assignee ${assignee.id} on task ${taskId}:`, error);
          }
        }
      }
      // Delete master if exists
      if (task.google_event_id) {
        await deleteMasterCalendarEvent(task.google_event_id);
      }
    } catch (error) {
      console.error('❌ Google Calendar delete error:', error);
    }
  })();
};
// Helper: Send redo email with all comments to all assignees
const sendRedoEmail = async (task) => {
  (async () => {
    try {
      const assignees = await task.getAssignees({ attributes: ['username', 'email'] });
      const assigneeEmails = assignees.map(a => a.email);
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
        assigneeEmails,
        `You Have an Activity to Redo: ${task.title}`,
        `
          <p>Hello,</p>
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
  const keys = await redisClient.keys('tasks:page:*');
  if (keys.length > 0) {
    await redisClient.del(keys);
  }
  console.log('Task caches invalidated');
};
// Helper: Get task statistics (cached) - unchanged, as status is per-task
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
  const aggregated = {
    total: 0,
    assigned: 0,
    in_progress: 0,
    pending_review: 0,
    completed: 0,
    rejected_redo: 0,
    overdue: 0,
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
  // Overdue count (date-based; enhance with time later)
  const overdueCount = await Task.count({
    where: {
      end_date: { [Op.lt]: new Date() },
      status: { [Op.notIn]: ['completed'] },
    },
  });
  aggregated.overdue = overdueCount;
  await redisClient.set(cacheKey, JSON.stringify(aggregated), { EX: 300 });
  return aggregated;
};
// Helper: Get recent in-progress activities (global for allocators, user-specific otherwise)
const getRecentInProgress = async (isAllocator, userId) => {
  let where = { status: 'in_progress' };
  let include = [{ model: User, as: 'assignees', attributes: ['id', 'username', 'email'] }];
  if (!isAllocator) {
    where = {}; // Will filter via include
    include[0].where = { id: userId };
    include[0].required = true;
  }
  const recentInProgress = await Task.findAll({
    where,
    include,
    order: [['created_at', 'DESC']],
    limit: 5,
  });
  return recentInProgress.map(t => t.toJSON()); // Nested assignees included
};
const taskController = {
  async getSearchAssignees(req, res) {
    try {
      const { query } = req.query;
      if (!query) {
        return res.status(400).json({ message: 'Search query is required to find assignees' });
      }
      const users = await User.findAll({
        where: {
          [Op.or]: [
            { username: { [Op.iLike]: `%${query}%` } },
            { email: { [Op.iLike]: `%${query}%` } },
          ],
          is_active: true,
        },
        attributes: ['id', 'username', 'email'],
        limit: 10,
      });
      res.json(users.map(u => u.toJSON()));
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
      const assigneeId = parseInt(req.query.assignee_id) || null; // Optional filter for dashboard
      const status = req.query.status || '';
      const sortField = req.query.sortField || 'created_at';
      const sortDir = req.query.sortDir || 'DESC';
      // Build filters
      const filters = {};
      if (search) {
        filters[Op.or] = [
          { title: { [Op.iLike]: `%${search}%` } },
          { description: { [Op.iLike]: `%${search}%` } },
        ];
      }
      if (status) {
        filters.status = status;
      }
      const include = [{
        model: User,
        as: 'assignees',
        attributes: ['id', 'username', 'email'],
        through: { attributes: [] },
      }];
      if (assigneeId) {
        include[0].where = { id: assigneeId };
        include[0].required = true;
      }
      const order = [[sortField, sortDir]];
      const cacheKey = `tasks:page:${page}:${limit}:${assigneeId || 'all'}:${status || 'all'}:${search || 'no'}`;
      let cachedData = await redisClient.get(cacheKey);
      let total;
      if (cachedData) {
        const parsed = JSON.parse(cachedData);
        total = parsed.total;
        const data = parsed.data;
        res.json({
          data,
          total,
          page,
          pages: Math.ceil(total / limit),
          stats: await getTaskStats(),
        });
      } else {
        const { count, rows } = await Task.findAndCountAll({
          where: filters,
          include,
          limit,
          offset,
          order,
          distinct: true, // For accurate count with include
        });
        total = count;
        const ttl = search ? 60 : 300;
        await redisClient.set(cacheKey, JSON.stringify({ data: rows.map(r => r.toJSON()), total }), { EX: ttl });
        res.json({
          data: rows.map(r => r.toJSON()),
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
      const { title, description, start_date, end_date, start_time, end_time, assignee_ids, is_recurring, recurrence_rule, recurrence_until } = req.body;
      const allocator_id = req.user.userId;
      if (!title || !assignee_ids || !Array.isArray(assignee_ids) || assignee_ids.length === 0 || !start_date || !end_date) {
        return res.status(400).json({ message: 'Please provide title, at least one assignee, start date, and end date.' });
      }
      const assignees = await User.findAll({ where: { id: { [Op.in]: assignee_ids } } });
      if (assignees.length !== assignee_ids.length) {
        return res.status(404).json({ message: 'One or more selected assignees not found.' });
      }
      const task = await Task.create({
        title,
        description,
        start_date,
        end_date,
        start_time,
        end_time,
        allocator_id,
        status: 'assigned',
        is_recurring: is_recurring || false,
        recurrence_rule: recurrence_rule || null,
        recurrence_until: recurrence_until || null,
      });
      // Create assignee links (google_event_id null initially)
      await TaskAssignee.bulkCreate(assignee_ids.map(id => ({ task_id: task.id, assignee_id: id })));
      // Reload task with assignees
      await task.reload({ include: [{ model: User, as: 'assignees', attributes: ['id', 'username', 'email'] }] });
      // Async email and calendar sync
      sendCreationEmail(task);
      syncToCalendars(task.id);
      await invalidateTaskCache();
      const io = getIo();
      io.emit('activity_created', task.toJSON());
      res.status(201).json({ message: 'Activity created successfully.', activity: task });
    } catch (error) {
      console.error('Error creating activity:', error);
      res.status(500).json({ message: 'Failed to create activity. Please check your input and try again.' });
    }
  },
  async getTaskById(req, res) {
    try {
      const { id } = req.params;
      const task = await Task.findByPk(id, {
        include: [
          { model: User, as: 'assignees', attributes: ['id', 'username', 'email'] },
          { model: User, as: 'allocator', attributes: ['id', 'username', 'email'] },
        ],
      });
      if (!task) {
        return res.status(404).json({ message: 'Activity not found. It may have been deleted.' });
      }
      const comments = await TaskComment.findAll({
        where: { task_id: id },
        order: [['created_at', 'ASC']],
        include: [{ model: User, as: 'commenter', attributes: ['username'] }], // Enrich commenter
      });
      res.json({ ...task.toJSON(), comments: comments.map(c => c.toJSON()) });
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
      const task = await Task.findByPk(id, { include: [{ model: User, as: 'assignees' }] });
      if (!task) {
        return res.status(404).json({ message: 'Activity not found. It may have been deleted.' });
      }
      const isAllocator = task.allocator_id === userId;
      const isAssignee = task.assignees.some(a => a.id === userId);
      if (!isAllocator && !isAssignee) {
        return res.status(403).json({ message: 'You must be the allocator or an assignee to update this activity.' });
      }
      // Non-allocator statuses: only assignees
      if (['in_progress', 'pending_review'].includes(status) && isAllocator && !isAssignee) {
        return res.status(403).json({
          message: 'As the allocator, you cannot update to assignee-only statuses.',
        });
      }
      // Allocator-only statuses: only allocator
      if (['completed', 'rejected_redo'].includes(status) && !isAllocator) {
        return res.status(403).json({
          message: 'Only the allocator can approve (Completed) or reject (Rejected/Redo) activities.',
        });
      }
      let notifyAssignees = false;
      let newStatus = status;
      let updateMessage = '';
      if (status === 'completed' && !isAllocator) {
        newStatus = 'pending_review';
        updateMessage = 'Activity submitted for review.';
      } else if (status === 'rejected_redo' && isAllocator) {
        notifyAssignees = true;
        newStatus = 'rejected_redo';
        updateMessage = 'Activity rejected for redo. Assignees notified.';
      } else if (status === 'completed' && isAllocator) {
        updateMessage = 'Activity approved and marked as completed.';
      } else if (status === 'in_progress' && isAssignee) {
        updateMessage = 'Activity marked as in progress.';
      } else if (status === 'pending_review' && isAssignee) {
        updateMessage = 'Activity marked as pending review.';
      }
      await task.update({ status: newStatus, updated_at: new Date() });
      if (notifyAssignees) {
        sendRedoEmail(task);
      }
      if (newStatus === 'completed') {
        updateAllCalendarEvents(task.id, {
          summary: `Completed: ${task.title}`,
          colorId: '8',
        });
      }
      await invalidateTaskCache();
      const io = getIo();
      const enrichedTask = await Task.findByPk(id, { include: [{ model: User, as: 'assignees', attributes: ['id', 'username', 'email'] }] });
      io.emit('activity_updated', { ...enrichedTask.toJSON(), status: newStatus });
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
      if (!comment || comment.trim().length < 3) {
        return res.status(400).json({ message: 'Comment must be at least 3 characters long.' });
      }
      const task = await Task.findByPk(id);
      if (!task) {
        return res.status(404).json({ message: 'Activity not found.' });
      }
      if (task.allocator_id !== commenter_id) {
        return res.status(403).json({ message: 'Only the activity allocator can add comments.' });
      }
      const taskComment = await TaskComment.create({
        task_id: id,
        commenter_id,
        comment: comment.trim(),
      });
      // Reload with commenter
      await taskComment.reload({ include: [{ model: User, as: 'commenter', attributes: ['username'] }] });
      const assignees = await task.getAssignees({ attributes: ['email'] });
      const assigneeEmails = assignees.map(a => a.email);
      sendTaskEmail(
        assigneeEmails,
        `New Comment on Your Activity: ${task.title}`,
        `
          <p>Hello,</p>
          <p>A new comment has been added to your activity "${task.title}":</p>
          <p>${comment}</p>
          <p>Please check the dashboard.</p>
          <p>Best,</p>
          <p>Activities Management System</p>
        `
      );
      // Check for redo trigger
      const lowerComment = comment.toLowerCase();
      if (lowerComment.includes('redo') || lowerComment.includes('reject')) {
        await task.update({ status: 'rejected_redo', updated_at: new Date() });
        sendRedoEmail(task);
        res.status(201).json({
          message: 'Comment added and activity status updated to Rejected/Redo. Assignees notified.',
          comment: taskComment.toJSON(),
        });
      } else {
        res.status(201).json({
          message: 'Comment added successfully. Assignees notified via email.',
          comment: taskComment.toJSON(),
        });
      }
      await invalidateTaskCache();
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
      const stats = await getTaskStats();
      const isAllocator = currentUser.role === 'allocator'; // Assume role field exists
      let where = {};
      let include = [{ model: User, as: 'assignees', attributes: ['id', 'username', 'email'] }];
      if (isAllocator) {
        where = { allocator_id: userId };
      } else {
        include[0].where = { id: userId };
        include[0].required = true;
      }
      const userTasks = await Task.findAll({
        where,
        include,
        order: [['created_at', 'DESC']],
        limit: 500,
      });
      const enrichedUserTasks = userTasks.map(t => t.toJSON());
      // Group tasks by status for pie modal
      const tasksByStatus = enrichedUserTasks.reduce((acc, task) => {
        acc[task.status] = acc[task.status] || [];
        acc[task.status].push(task);
        return acc;
      }, {});
      // Overdue for user (date-based)
      const overdueUser = enrichedUserTasks.filter(t => new Date(t.end_date) < new Date() && t.status !== 'completed').length;
      const recentInProgress = await getRecentInProgress(isAllocator, userId);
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
      // Sync delete to calendars first
      deleteAllCalendarEvents(id);
      await task.destroy(); // Cascades to task_assignees and comments
      await invalidateTaskCache();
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
      // Allowed updates (no assignee/status here; use specific endpoints)
      const allowedUpdates = ['title', 'description', 'start_date', 'end_date', 'start_time', 'end_time', 'is_recurring', 'recurrence_rule', 'recurrence_until'];
      const validUpdates = {};
      for (const key of allowedUpdates) {
        if (updates[key] !== undefined) validUpdates[key] = updates[key];
      }
      if (Object.keys(validUpdates).length === 0) {
        return res.status(400).json({ message: 'No valid updates provided.' });
      }
      await task.update({ ...validUpdates, updated_at: new Date() });
      // Sync calendar if relevant fields changed
      if (updates.start_date || updates.end_date || updates.start_time || updates.end_time || updates.title || updates.description || updates.is_recurring || updates.recurrence_rule || updates.recurrence_until) {
        syncToCalendars(id);
      }
      await invalidateTaskCache();
      const io = getIo();
      const updatedTask = await Task.findByPk(id, { include: [{ model: User, as: 'assignees', attributes: ['id', 'username', 'email'] }] });
      io.emit('activity_updated', updatedTask.toJSON());
      res.json({ message: 'Activity updated successfully.', activity: updatedTask });
    } catch (error) {
      console.error('Error updating activity:', error);
      res.status(500).json({ message: 'Failed to update activity. Please try again.' });
    }
  },
  // NEW: Endpoint to add/remove assignees (optional, for flexibility like Trello)
  async updateAssignees(req, res) {
    try {
      const { id } = req.params;
      const { assignee_ids } = req.body; // Array to add/set
      const allocator_id = req.user.userId;
      const task = await Task.findByPk(id);
      if (!task) {
        return res.status(404).json({ message: 'Activity not found.' });
      }
      if (task.allocator_id !== allocator_id) {
        return res.status(403).json({ message: 'Only the allocator can update assignees.' });
      }
      if (!assignee_ids || !Array.isArray(assignee_ids) || assignee_ids.length === 0) {
        return res.status(400).json({ message: 'Provide a non-empty array of assignee_ids.' });
      }
      const assignees = await User.findAll({ where: { id: { [Op.in]: assignee_ids } } });
      if (assignees.length !== assignee_ids.length) {
        return res.status(404).json({ message: 'One or more assignees not found.' });
      }
      // Delete events for removed assignees
      const currentTaskAssignees = await TaskAssignee.findAll({
        where: { task_id: id },
        include: [{ model: User, attributes: ['refresh_token'] }],
      });
      const currentAssigneeIds = currentTaskAssignees.map(ta => ta.assignee_id);
      const removedIds = currentAssigneeIds.filter(aid => !assignee_ids.includes(aid));
      for (const removedId of removedIds) {
        const ta = currentTaskAssignees.find(t => t.assignee_id === removedId);
        if (ta && ta.google_event_id && ta.User.refresh_token) {
          try {
            const userOAuth = new google.auth.OAuth2(
              process.env.GOOGLE_CLIENT_ID,
              process.env.GOOGLE_CLIENT_SECRET,
              process.env.GOOGLE_REDIRECT_URI
            );
            userOAuth.setCredentials({ refresh_token: ta.User.refresh_token });
            const { token } = await userOAuth.getAccessToken();
            userOAuth.setCredentials({ access_token: token });
            const userCalendar = google.calendar({ version: 'v3', auth: userOAuth });
            await userCalendar.events.delete({
              calendarId: 'primary',
              eventId: ta.google_event_id,
            });
          } catch (error) {
            console.error(`❌ Error deleting event for removed assignee ${removedId}:`, error);
          }
        }
      }
      // Clear existing and add new
      await TaskAssignee.destroy({ where: { task_id: id } });
      await TaskAssignee.bulkCreate(assignee_ids.map(aid => ({ task_id: id, assignee_id: aid })));
      // Reload and sync
      await task.reload({ include: [{ model: User, as: 'assignees' }] });
      syncToCalendars(id); // Sync with new assignees
      await invalidateTaskCache();
      const io = getIo();
      io.emit('activity_updated', task.toJSON());
      res.json({ message: 'Assignees updated successfully.', activity: task });
    } catch (error) {
      console.error('Error updating assignees:', error);
      res.status(500).json({ message: 'Failed to update assignees. Please try again.' });
    }
  },
};
module.exports = taskController;