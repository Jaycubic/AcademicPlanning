// server/models/MidTermSemFacultyFeedback.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const MidTermSemFacultyFeedback = sequelize.define('mid_term_sem_faculty_feedback', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
    allowNull: false,
  },
  course_feedback_name: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  primary_faculty_full_name: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  pf_visiting: {
    type: DataTypes.BOOLEAN,
    allowNull: true,
  },
  secondary_faculty_full_name: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  sf_visiting: {
    type: DataTypes.BOOLEAN,
    allowNull: true,
  },
  third_faculty_full_name: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  tf_visiting: {
    type: DataTypes.BOOLEAN,
    allowNull: true,
  },
  fourth_faculty_full_name: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  ff_visiting: {
    type: DataTypes.BOOLEAN,
    allowNull: true,
  },
  m1: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  m2: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  m3: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  m4: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  m5: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  m6: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  m7: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  m8: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  m9: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  department_account_name: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  course_offering: {
    type: DataTypes.TEXT,
    allowNull: false,
    unique: true,
  },
}, {
  schema: 'app',
  tableName: 'mid_term_sem_faculty_feedback',
  timestamps: true,
  createdAt: 'created_at',
  updatedAt: 'updated_at',
  indexes: [
    { fields: ['course_offering'] },
    { fields: ['department_account_name'] },
    { fields: ['primary_faculty_full_name'] },
    { name: 'mid_term_sem_faculty_feedback_dept_course', fields: ['department_account_name', 'course_offering'] },
  ],
});

module.exports = MidTermSemFacultyFeedback;