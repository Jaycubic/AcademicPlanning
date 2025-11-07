// server/models/TaskAssignee.js (NEW)
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const TaskAssignee = sequelize.define('task_assignee', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
    allowNull: false,
  },
  task_id: {
    type: DataTypes.INTEGER,
    allowNull: false,
    references: {
      model: 'tasks',
      key: 'id',
    },
  },
  assignee_id: {
    type: DataTypes.INTEGER,
    allowNull: false,
    references: {
      model: 'users',
      key: 'id',
    },
  },
  assigned_at: {
    type: DataTypes.DATE,
    allowNull: false,
    defaultValue: DataTypes.NOW,
  },
}, {
  schema: 'app',
  tableName: 'task_assignees',
  timestamps: false, // No extra timestamps beyond assigned_at
  indexes: [
    { unique: true, fields: ['task_id', 'assignee_id'] },
    { fields: ['task_id'] },
    { fields: ['assignee_id'] },
    { fields: ['assignee_id', 'task_id'] },
  ],
});

module.exports = TaskAssignee;