// server/models/CourseAreaMaster.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const CourseAreaMaster = sequelize.define('course_area_master', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
    allowNull: false,
  },
  area: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  course_code: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  transcript_course_name: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  level: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  active: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  course_id: {
    type: DataTypes.TEXT,
    allowNull: false,
    unique: true,
  },
  credits_for_area: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
}, {
  schema: 'app',
  tableName: 'course_area_master',
  timestamps: true,
  underscored: true,
  indexes: [
    { fields: ['course_id'] },
    { fields: ['area'] },
    { fields: ['course_code'] },
    { fields: ['level'] },
    { fields: ['active'] },
    { fields: ['area', 'course_code'] },
  ],
});

module.exports = CourseAreaMaster;