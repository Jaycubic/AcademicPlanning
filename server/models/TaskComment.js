// server/models/TaskComment.js (UNCHANGED)
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const TaskComment = sequelize.define('task_comment', {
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
  commenter_id: {
    type: DataTypes.INTEGER,
    allowNull: false,
    references: {
      model: 'users',
      key: 'id',
    },
  },
  comment: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
}, {
  schema: 'app',
  tableName: 'task_comments',
  timestamps: true,
  underscored: true,
  indexes: [
    { fields: ['task_id'] },
    { fields: ['commenter_id'] },
    { fields: ['created_at'] },
    { fields: ['task_id', 'commenter_id'] },
  ],
});

module.exports = TaskComment;