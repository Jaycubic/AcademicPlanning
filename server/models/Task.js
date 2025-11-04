// server/models/Task.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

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
  allocator_id: {
    type: DataTypes.INTEGER,
    allowNull: false,
    references: {
      model: 'users',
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
  assignee_email: {
    type: DataTypes.TEXT,
    allowNull: false,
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
}, {
  schema: 'app',
  tableName: 'tasks',
  timestamps: true,
  underscored: true,
  indexes: [
    { fields: ['allocator_id'] },
    { fields: ['assignee_id'] },
    { fields: ['assignee_email'] },
    { fields: ['status'] },
    { fields: ['start_date'] },
    { fields: ['end_date'] },
    { fields: ['allocator_id', 'status'] },
    { fields: ['assignee_id', 'status'] },
    { fields: ['start_date', 'end_date'] },
  ],
});

module.exports = Task;