// server/models/MidTermFeedbackQuestion.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const MidTermFeedbackQuestion = sequelize.define('mid_term_feedback_questions', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
    allowNull: false,
  },
  question_order: {
    type: DataTypes.INTEGER,
    allowNull: false,
    unique: true,
  },
  question_text: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
}, {
  schema: 'app',
  tableName: 'mid_term_feedback_questions',
  timestamps: true,
  createdAt: 'created_at',
  updatedAt: 'updated_at',
  indexes: [
    { fields: ['question_order'] },
  ],
});

module.exports = MidTermFeedbackQuestion;