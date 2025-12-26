// server/models/FoundationCorePlanning.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const FoundationCorePlanning = sequelize.define('foundation_core_planning', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
    allowNull: false,
  },
  academic_year: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  batch: {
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
  course_offering_id: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  course_title: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  credits: {
    type: DataTypes.TEXT,
    allowNull: false,  // Match table NOT NULL; empties will be ""
  },
  section_id: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  capacity: {
    type: DataTypes.INTEGER,
    allowNull: true,  // Matches table
  },
  major: {
    type: DataTypes.TEXT,
    allowNull: false,  // Match table
  },
  minor: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  faculty_name: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  regular_visiting: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  department: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  area: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  school: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
}, {
  schema: 'app',
  tableName: 'foundation_core_planning',
  timestamps: true,
  underscored: true,
  indexes: [
    { fields: ['academic_year'] },
    { fields: ['academic_year', 'id'] },
    { fields: ['batch'] },
    { fields: ['semester'] },
    { fields: ['course_code'] },
    { fields: ['department'] },
    { fields: ['department', 'batch'] },
    { fields: ['area'] },
    { fields: ['major'] },
  ],
});

module.exports = FoundationCorePlanning;