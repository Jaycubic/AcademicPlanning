// server/models/AnnexureStudentCourses.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const AnnexureStudentCourses = sequelize.define('annexurestudentcourses', {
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
  student_name: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  batch: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  academic_year: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  semester: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  course_code: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  course_title: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  credits: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  year: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  attribute: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  department: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  area: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  source_type: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  annexure_id: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  created_at: {
    type: DataTypes.DATE,
    allowNull: false,
    defaultValue: DataTypes.NOW,
  },
}, {
  schema: 'app',
  tableName: 'annexurestudentcourses',
  timestamps: false,
  indexes: [
    { fields: ['student_id'] },
    { fields: ['batch'] },
    { fields: ['academic_year'] },
    { fields: ['semester'] },
    { fields: ['course_code'] },
    { fields: ['area'] },
    { fields: ['department'] },
    { fields: ['student_id', 'batch'] },
    { fields: ['academic_year', 'batch', 'semester', 'course_code'] },
  ],
});

module.exports = AnnexureStudentCourses;