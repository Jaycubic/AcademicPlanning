// server/models/CommentAnalysis.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const CommentAnalysis = sequelize.define('comment_analysis', {
  id: {
    type:          DataTypes.INTEGER,
    primaryKey:    true,
    autoIncrement: true,
    allowNull:     false,
  },
  feedback_id: {
    type:       DataTypes.INTEGER,
    allowNull:  false,
    unique:     true,   // one analysis row per feedback row
    references: {
      model: { tableName: 'end_term_sem_faculty_feedback', schema: 'app' },
      key:   'id',
    },
    onDelete: 'CASCADE',
  },
  // Snapshot of the comment text at analysis time (avoids re-joining on reads)
  comment: {
    type:      DataTypes.TEXT,
    allowNull: true,
  },
  sentiment: {
    type:      DataTypes.ENUM('positive', 'neutral', 'negative'),
    allowNull: false,
  },
  analyzed_at: {
    type:         DataTypes.DATE,
    allowNull:    false,
    defaultValue: DataTypes.NOW,
  },
  model_used: {
    type:      DataTypes.TEXT,
    allowNull: true,
    comment:   'e.g. gemini-1.5-flash',
  },
}, {
  schema:    'app',
  tableName: 'comment_analysis',
  timestamps: true,
  createdAt: 'created_at',
  updatedAt: 'updated_at',
  indexes: [
    { fields: ['feedback_id'], unique: true },
    { fields: ['sentiment'] },
    { fields: ['analyzed_at'] },
  ],
});

module.exports = CommentAnalysis;