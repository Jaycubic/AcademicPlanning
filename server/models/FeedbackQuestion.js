const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const FeedbackQuestion = sequelize.define('feedback_questions', {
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
  tableName: 'feedback_questions',
  timestamps: true,
  createdAt: 'created_at',
  updatedAt: 'updated_at',
  indexes: [
    { fields: ['question_order'] },
  ],
});

module.exports = FeedbackQuestion;