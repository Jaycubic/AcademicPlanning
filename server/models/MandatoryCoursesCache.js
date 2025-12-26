// server/models/MandatoryCoursesCache.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const MandatoryCoursesCache = sequelize.define('mandatory_courses_cache', {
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
  academic_year: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  semester: {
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
  mandatory_courses: {
    type: DataTypes.ARRAY(DataTypes.TEXT),
    allowNull: false,
    defaultValue: [],
  },
}, {
  schema: 'app',
  tableName: 'mandatory_courses_cache',
  timestamps: true,
  underscored: true,
  indexes: [
    { fields: ['batch'] },
    { fields: ['academic_year'] },
    { fields: ['semester'] },
    { fields: ['specialization'] },
    { unique: true, fields: ['batch', 'academic_year', 'semester', 'specialization', 'category'] },
  ],
});

module.exports = MandatoryCoursesCache;