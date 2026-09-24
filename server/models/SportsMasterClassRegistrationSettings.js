// server/models/SportsMasterClassRegistrationSettings.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

/**
 * MasterClass Registration Settings singleton model (id = 1)
 * 
 * Controls form opening/closing schedule, fees, and emergency override switch.
 */
const SportsMasterClassRegistrationSettings = sequelize.define('sports_masterclass_registration_settings', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    defaultValue: 1,
  },
  opens_at: {
    type: DataTypes.DATE,
    allowNull: false,
  },
  closes_at: {
    type: DataTypes.DATE,
    allowNull: false,
  },
  regular_fee: {
    type: DataTypes.DECIMAL(6, 2),
    allowNull: false,
    defaultValue: 200.00,
  },
  emergency_fee: {
    type: DataTypes.DECIMAL(6, 2),
    allowNull: false,
    defaultValue: 300.00,
  },
  emergency_override_active: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false,
  },
  emergency_override_note: {
    type: DataTypes.STRING(255),
    allowNull: true,
  },
  emergency_activated_by_user_id: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  emergency_activated_by_username: {
    type: DataTypes.STRING(100),
    allowNull: true,
  },
  emergency_activated_at: {
    type: DataTypes.DATE,
    allowNull: true,
  },
  updated_by_user_id: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  updated_by_username: {
    type: DataTypes.STRING(100),
    allowNull: true,
  },
}, {
  schema: 'app',
  tableName: 'sports_masterclass_registration_settings',
  timestamps: true,
  underscored: true,
});

module.exports = SportsMasterClassRegistrationSettings;
