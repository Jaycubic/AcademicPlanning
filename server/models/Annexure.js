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
  major: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  minor: {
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
  school: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  class_year: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
}, {
  schema: 'app',
  tableName: 'annexure',
  timestamps: false,
  indexes: [
    { fields: ['academic_year'] },
    { fields: ['batch'] },
    { fields: ['semester'] },
    { fields: ['course_code'] },
    { fields: ['major'] },
    { fields: ['minor'] },
    { fields: ['department'] },
    { fields: ['area'] },
    { fields: ['school'] },
    { fields: ['class_year'] },
  ],
});

module.exports = Annexure;