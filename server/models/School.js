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
  dean: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  email_id: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
}, {
  schema: 'app',
  tableName: 'school',
  timestamps: false,
  indexes: [
    { fields: ['code'] },
    { fields: ['dean'] },
    { fields: ['email_id'] },
  ],
});

module.exports = School;