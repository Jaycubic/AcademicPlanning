const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const PgSportsShortfall = sequelize.define('pg_sports_shortfall', {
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
  shortfall_details: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  count_passed: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0,
  },
  audit_date: {
    type: DataTypes.DATE,
    allowNull: false,
    defaultValue: DataTypes.NOW,
  },
}, {
  schema: 'app',
  tableName: 'pg_sports_shortfall',
  timestamps: false,
  indexes: [
    { fields: ['student_id'] },
    { fields: ['batch'] },
    { fields: ['academic_year'] },
    { fields: ['period'] },
    { fields: ['audit_date'] },
    { unique: true, fields: ['student_id', 'batch', 'academic_year', 'period'], name: 'pg_sports_unique_audit' },
  ],
});

module.exports = PgSportsShortfall;
