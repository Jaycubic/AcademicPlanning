// server/models/PgMscAudit/PgCoreCourseMandatoryCache.js
const { DataTypes } = require('sequelize');
const sequelize = require('../../config/connection');

const PgCoreCourseMandatoryCache = sequelize.define('pg_core_course_mandatory_cache', {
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
  area: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  mandatory_courses: {
    type: DataTypes.ARRAY(DataTypes.TEXT),
    allowNull: true,
    defaultValue: [],
  },
  updated_at: {
    type: DataTypes.DATE,
    allowNull: false,
    defaultValue: DataTypes.NOW,
  },
}, {
  schema: 'app',
  tableName: 'pg_core_course_mandatory_cache',
  timestamps: false,
  indexes: [
    { 
      unique: true, 
      fields: ['batch', 'academic_year', 'semester', 'area'],
      name: 'idx_pg_core_cache_unique'
    },
  ],
});

module.exports = PgCoreCourseMandatoryCache;
