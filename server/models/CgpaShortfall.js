// server/models/CgpaShortfall.js
// Model for cgpashortfall table

const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const CgpaShortfall = sequelize.define('cgpashortfall', {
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
  cumulative_gpa: {
    type: DataTypes.DECIMAL(4, 2),
    allowNull: false,
  },
  audit_date: {
    type: DataTypes.DATE,
    allowNull: false,
    defaultValue: DataTypes.NOW,
  },
}, {
  schema: 'app',
  tableName: 'cgpashortfall',
  timestamps: false,  // Use audit_date instead
  indexes: [
    { fields: ['student_id'] },
    { fields: ['batch'] },
    { fields: ['academic_year'] },
    { fields: ['period'] },
    { fields: ['audit_date'] },
    { unique: true, fields: ['student_id', 'batch', 'academic_year', 'period'] },
  ],
});

module.exports = CgpaShortfall;