// server/models/FoundationCoreShortfall.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const FoundationCoreShortfall = sequelize.define('foundation_core_shortfall', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
    allowNull: false,
  },
  student_id: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  student_name: {
    type: DataTypes.TEXT,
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
  period: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  missing_courses: {
    type: DataTypes.ARRAY(DataTypes.TEXT),
    allowNull: true,
    defaultValue: [],
  },
  failed_courses: {
    type: DataTypes.ARRAY(DataTypes.TEXT),
    allowNull: true,
    defaultValue: [],
  },
  audit_date: {
    type: DataTypes.DATE,
    allowNull: false,
    defaultValue: DataTypes.NOW,
  },
}, {
  schema: 'app',
  tableName: 'foundation_core_shortfall',
  timestamps: false,
  indexes: [
    { fields: ['student_id'], name: 'idx_foundation_student_id' },
    { fields: ['batch'], name: 'idx_foundation_batch' },
    { fields: ['academic_year'], name: 'idx_foundation_academic_year' },
    { fields: ['period'], name: 'idx_foundation_period' },
    { unique: true, fields: ['student_id', 'batch', 'academic_year', 'period'], name: 'idx_foundation_unique' },
  ],
});

module.exports = FoundationCoreShortfall;