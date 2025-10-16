// server/models/Faculty.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const Faculty = sequelize.define('faculty', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
    allowNull: false,
  },
  employee_id: {
    type: DataTypes.TEXT,
    allowNull: false,
    unique: true,
  },
  name: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  designation: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  school_id: {
    type: DataTypes.INTEGER,
    allowNull: true,
    references: {
      model: 'school',
      key: 'id',
    },
  },
  reporting_manager: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  department_id: {
    type: DataTypes.INTEGER,
    allowNull: true,
    references: {
      model: 'department',
      key: 'id',
    },
  },
  area_id: {
    type: DataTypes.INTEGER,
    allowNull: true,
    references: {
      model: 'area',
      key: 'id',
    },
  },
  active: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
}, {
  schema: 'app',
  tableName: 'faculty',
  timestamps: false,
  indexes: [
    { fields: ['employee_id'] },
    { fields: ['school_id'] },
    { fields: ['department_id'] },
    { fields: ['area_id'] },
  ],
});

module.exports = Faculty;