// server/models/MandatoryCoursesCache.js
// Updated model with custom index name to avoid length limit issues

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
    { fields: ['batch'], name: 'idx_mandatory_batch' },
    { fields: ['academic_year'], name: 'idx_mandatory_academic_year' },
    { fields: ['semester'], name: 'idx_mandatory_semester' },
    { fields: ['specialization'], name: 'idx_mandatory_specialization' },
    { 
      unique: true, 
      fields: ['batch', 'academic_year', 'semester', 'specialization', 'category'],
      name: 'idx_mandatory_unique_key'  // Short custom name to avoid truncation
    },
  ],
});

module.exports = MandatoryCoursesCache;