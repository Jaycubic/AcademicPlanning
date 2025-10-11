// server/models/StudentsMajorMinor.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const StudentsMajorMinor = sequelize.define('studentsmajorminor', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
    allowNull: false,
  },
  student_id: {
    type: DataTypes.TEXT,
    allowNull: false,
    unique: true,
  },
  student_name: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  email: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  major: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  minor: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  degree: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  batch: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
}, {
  schema: 'app',
  tableName: 'studentsmajorminor',
  timestamps: false,
  indexes: [
    { fields: ['student_id'] },
    { fields: ['major'] },
    { fields: ['minor'] },
    { fields: ['degree'] },
    { fields: ['batch'] },
  ],
});

module.exports = StudentsMajorMinor;