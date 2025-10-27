// server/models/Criteria.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const Criteria = sequelize.define('criteria', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
    allowNull: false,
  },
  academic_year: {
    type: DataTypes.TEXT,
    allowNull: false,
    unique: true,
  },
  enabled: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false,
  },
  created_at: {
    type: DataTypes.DATE,
    allowNull: false,
    defaultValue: DataTypes.NOW,
  },
  updated_at: {
    type: DataTypes.DATE,
    allowNull: false,
    defaultValue: DataTypes.NOW,
  },
}, {
  schema: 'app',
  tableName: 'criteria',
  timestamps: true,
  underscored: true,
  indexes: [
    { fields: ['enabled'] },
    { fields: ['academic_year'] },
  ],
});

module.exports = Criteria;