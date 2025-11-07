// server/models/Task.js (UPDATED)
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');
const User = require('./User'); // Assume User model exists
const TaskAssignee = require('./TaskAssignee');

const Task = sequelize.define('task', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
    allowNull: false,
  },
  title: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  description: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  start_date: {
    type: DataTypes.DATEONLY,
    allowNull: true,
  },
  end_date: {
    type: DataTypes.DATEONLY,
    allowNull: true,
  },
  start_time: {
    type: DataTypes.TIME,
    allowNull: true,
  },
  end_time: {
    type: DataTypes.TIME,
    allowNull: true,
  },
  allocator_id: {
    type: DataTypes.INTEGER,
    allowNull: false,
    references: {
      model: 'users',
      key: 'id',
    },
  },
  status: {
    type: DataTypes.ENUM(
      'assigned',
      'in_progress',
      'pending_review',
      'completed',
      'rejected_redo'
    ),
    allowNull: false,
    defaultValue: 'assigned',
  },
  is_recurring: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false,
  },
  recurrence_rule: {
    type: DataTypes.TEXT,
    allowNull: true, // e.g., "FREQ=WEEKLY;BYDAY=MO"
  },
  recurrence_until: {
    type: DataTypes.DATEONLY,
    allowNull: true,
  },
  google_event_id: { // Existing, assuming you added it previously
    type: DataTypes.STRING,
    allowNull: true,
  },
  google_calendar_id: { // Existing
    type: DataTypes.STRING,
    allowNull: true,
  },
}, {
  schema: 'app',
  tableName: 'tasks',
  timestamps: true,
  underscored: true,
  indexes: [
    { fields: ['allocator_id'] },
    { fields: ['status'] },
    { fields: ['start_date'] },
    { fields: ['end_date'] },
    { fields: ['start_time'] },
    { fields: ['end_time'] },
    { fields: ['is_recurring'] },
    { fields: ['allocator_id', 'status'] },
    { fields: ['start_date', 'end_date'] },
  ],
});

// Associations
Task.belongsTo(User, { as: 'allocator', foreignKey: 'allocator_id' });
Task.belongsToMany(User, {
  through: TaskAssignee,
  as: 'assignees',
  foreignKey: 'task_id',
  otherKey: 'assignee_id',
});
User.belongsToMany(Task, {
  through: TaskAssignee,
  as: 'assigned_tasks',
  foreignKey: 'assignee_id',
  otherKey: 'task_id',
});

module.exports = Task;