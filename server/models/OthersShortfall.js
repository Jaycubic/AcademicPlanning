// server/models/OthersShortfall.js

const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const OthersShortfall = sequelize.define('others_shortfall', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
    allowNull: false,
  },
  student_id: {
    type: DataTypes.STRING(50),
    allowNull: true,
  },
  student_name: {
    type: DataTypes.STRING(255),
    allowNull: true,
  },
  batch: {
    type: DataTypes.STRING(50),
    allowNull: true,
  },
  academic_year: {
    type: DataTypes.STRING(20),
    allowNull: true,
  },
  semester: {
    type: DataTypes.STRING(20),
    allowNull: true,
  },
  major: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  minor: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  shortfall_detail: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  audit_date: {
    type: DataTypes.DATE,
    allowNull: true,
    defaultValue: DataTypes.NOW,
  },
}, {
  schema: 'app',
  tableName: 'others_shortfall',
  timestamps: false,
});

module.exports = OthersShortfall;
