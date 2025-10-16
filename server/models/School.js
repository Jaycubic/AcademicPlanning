// server/models/School.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const School = sequelize.define('school', {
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
  description: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
}, {
  schema: 'app',
  tableName: 'school',
  timestamps: false,
  indexes: [
    { fields: ['code'] },
  ],
});

module.exports = School;