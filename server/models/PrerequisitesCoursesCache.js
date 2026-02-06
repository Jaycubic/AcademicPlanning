// server/models/PrerequisitesCoursesCache.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const PrerequisitesCoursesCache = sequelize.define('prerequisites_courses_cache', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
    allowNull: false,
  },
  batch: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  specialization: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  category: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  prerequisite_courses: {
    type: DataTypes.JSONB,
    allowNull: false,
    defaultValue: [],
  },
}, {
  schema: 'app',
  tableName: 'prerequisites_courses_cache',
  timestamps: true,
  underscored: true,
  indexes: [
    { fields: ['batch'], name: 'idx_prereq_batch' },
    { fields: ['specialization', 'category'], name: 'idx_prereq_spec_cat' },
    { 
      unique: true, 
      fields: ['batch', 'specialization', 'category'],
      name: 'idx_prereq_unique_key'
    },
  ],
});

module.exports = PrerequisitesCoursesCache;
