// server/models/Annexure.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const Annexure = sequelize.define('annexure', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
    allowNull: false,
  },
  code: {
    type: DataTypes.TEXT,
    allowNull: false,
    unique: true,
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
  course_title: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  credits: {
    type: DataTypes.TEXT,
    allowNull: false,  // Match table NOT NULL; empties will be ""
  },
  capacity: {
    type: DataTypes.INTEGER,
    allowNull: false,  // Match table NOT NULL; empties become 0
  },
  year: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  attribute: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  category: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  short_name: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  department: {
    type: DataTypes.TEXT,
    allowNull: false,  // Match table
  },
  area: {
    type: DataTypes.TEXT,
    allowNull: false,  // Match table
  },
  course_type: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  sessions: {
    type: DataTypes.INTEGER,
    allowNull: true,  // Matches table
  },
}, {
  schema: 'app',
  tableName: 'annexure',
  timestamps: true,
  underscored: true,
  indexes: [
    { fields: ['code'] },
    { fields: ['academic_year'] },
    { fields: ['academic_year', 'id'] },
    { fields: ['batch'] },
    { fields: ['semester'] },
    { fields: ['course_code'] },
    { fields: ['department'] },
    { fields: ['department', 'batch'] },
    { fields: ['area'] },
  ],
});

module.exports = Annexure;