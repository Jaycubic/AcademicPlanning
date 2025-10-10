// server/models/RoleSetting.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const RoleSetting = sequelize.define('role_settings', {
  role_id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    allowNull: false,
  },
  setting_key: {
    type: DataTypes.TEXT,
    primaryKey: true,
    allowNull: false,
  },
  setting_value: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
}, {
  schema: 'app',
  tableName: 'role_settings',
  timestamps: false,
});

module.exports = RoleSetting;