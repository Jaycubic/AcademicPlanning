// server/models/Area.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const Area = sequelize.define('area', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
    allowNull: false,
  },
  name: {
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
}, {
  schema: 'app',
  tableName: 'area',
  timestamps: false,
  indexes: [
    { fields: ['department_id'] },
  ],
});

module.exports = Area;