// server/models/Annexure.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const Annexure = sequelize.define('annexure', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
    allowNull: false,
  },
  code: {
    type: DataTypes.TEXT,
    allowNull: false,
    unique: true,
  },
  academic_year: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  batch: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  semester: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  course_code: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  course_title: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  credits: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  capacity: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  year: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  attribute: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  category: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  short_name: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  department: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  area: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  createdAt: {
    type: DataTypes.DATE,
    allowNull: false,
    defaultValue: sequelize.literal('CURRENT_TIMESTAMP'),
    field: 'created_at'
  },
  updatedAt: {
    type: DataTypes.DATE,
    allowNull: false,
    defaultValue: sequelize.literal('CURRENT_TIMESTAMP'),
    field: 'updated_at'
  },
}, {
  schema: 'app',
  tableName: 'annexure',
  timestamps: false,
  underscored: true,
  indexes: [
    { fields: ['code'] },
    { fields: ['academic_year'] },
    { fields: ['academic_year', 'id'] },
    { fields: ['batch'] },
    { fields: ['semester'] },
    { fields: ['course_code'] },
    { fields: ['department'] },
    { fields: ['department', 'batch'] },
    { fields: ['area'] },
  ],
});

module.exports = Annexure;