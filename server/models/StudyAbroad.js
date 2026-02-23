// server/models/StudyAbroad.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const StudyAbroad = sequelize.define('study_abroad', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
    allowNull: false,
  },
  student_id: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  course_id: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  batch: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  course_code: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  course_name: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  credits: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  flame_course_mapped: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  category: {
    type: DataTypes.TEXT,
    allowNull: true,
  }
}, {
  schema: 'app',
  tableName: 'study_abroad',
  timestamps: true,
  underscored: true,
  indexes: [
    { fields: ['student_id'] },
    { fields: ['course_code'] },
    { fields: ['batch'] },
    { fields: ['category'] },
    { fields: ['flame_course_mapped'] }
  ],
});

module.exports = StudyAbroad;
