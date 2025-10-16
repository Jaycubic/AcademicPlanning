// server/models/Department.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const Department = sequelize.define('department', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
    allowNull: false,
  },
  description: {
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
}, {
  schema: 'app',
  tableName: 'department',
  timestamps: false,
  indexes: [
    { fields: ['school_id'] },
  ],
});

module.exports = Department;