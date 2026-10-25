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
  secondary_major: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  minor: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  discipline: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  discipline_description: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  discipline_selection_approval: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  cgpa: {
    type: DataTypes.DECIMAL(5, 2),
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
  created_at: {
    type: DataTypes.DATE,
    allowNull: true,
    defaultValue: DataTypes.NOW,
  },
}, {
  schema: 'app',
  tableName: 'studentsmajorminor',
  timestamps: false,
  indexes: [
    { fields: ['student_id'] },
    { fields: ['batch'] },
    { fields: ['major'] },
    { fields: ['minor'] },
    { fields: ['degree'] },
    { fields: ['secondary_major'] },
    { fields: ['discipline'] },
    { fields: ['cgpa'] },
  ],
});

module.exports = StudentsMajorMinor;