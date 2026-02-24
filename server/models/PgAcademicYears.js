// server/models/PgAcademicYears.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const PgAcademicYears = sequelize.define('pg_academic_years', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
    allowNull: false,
  },
  batch: {
    type: DataTypes.TEXT,
    allowNull: false,
    unique: true,
  },
  valid_academic_years: {
    type: DataTypes.JSONB,
    allowNull: false,
    defaultValue: [],
  },
}, {
  schema: 'app',
  tableName: 'pg_academic_years',
  timestamps: true,
  underscored: true,
  indexes: [
    { fields: ['batch'] },
    { fields: ['updated_at'] },
  ],
});

module.exports = PgAcademicYears;
