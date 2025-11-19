const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const MidTermFacultyFeedback = sequelize.define('mid_term_faculty_feedback', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
    allowNull: false,
  },
  course_feedback_name: {
    type: DataTypes.TEXT,
    allowNull: false,
    unique: true,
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
  q1: {
    type: DataTypes.BOOLEAN,
    allowNull: true,
  },
  q2: {
    type: DataTypes.BOOLEAN,
    allowNull: true,
  },
  q3: {
    type: DataTypes.BOOLEAN,
    allowNull: true,
  },
  q4: {
    type: DataTypes.BOOLEAN,
    allowNull: true,
  },
  q5: {
    type: DataTypes.BOOLEAN,
    allowNull: true,
  },
  q6: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  q7: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  q8: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  q9: {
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
  tableName: 'mid_term_faculty_feedback',
  timestamps: true,
  createdAt: 'created_at',
  updatedAt: 'updated_at',
  indexes: [
    { fields: ['course_offering'] },
    { fields: ['department_account_name'] },
    { fields: ['primary_faculty_full_name'] },
    { fields: ['course_feedback_name'] },
    { fields: ['department_account_name', 'course_offering'] },
  ],
});

module.exports = MidTermFacultyFeedback;