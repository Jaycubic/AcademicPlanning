// server/models/PgExperientialCoursesCache.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const PgExperientialCoursesCache = sequelize.define('pg_experiential_courses_cache', {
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
  year_level: {
    type: DataTypes.INTEGER,
    allowNull: false,
  },
  mandatory_courses: {
    type: DataTypes.ARRAY(DataTypes.TEXT),
    allowNull: false,
    defaultValue: [],
  },
}, {
  schema: 'app',
  tableName: 'pg_experiential_courses_cache',
  timestamps: true,
  underscored: true,
  indexes: [
    { fields: ['batch'], name: 'idx_pg_exp_cache_batch' },
    { fields: ['academic_year'], name: 'idx_pg_exp_cache_academic_year' },
    { fields: ['year_level'], name: 'idx_pg_exp_cache_year_level' },
    { unique: true, fields: ['batch', 'academic_year', 'year_level'], name: 'idx_pg_exp_cache_unique' },
  ],
});

module.exports = PgExperientialCoursesCache;