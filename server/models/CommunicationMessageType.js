// server/models/CommunicationMessageType.js
// Lookup table for all supported communication types.
// New types (e.g. "Suspension Warning") can be added via DB insert
// without code changes.
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const CommunicationMessageType = sequelize.define('communication_message_type', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  // Short machine-readable code, e.g. AW, AP, LOA
  code: {
    type: DataTypes.TEXT,
    allowNull: false,
    unique: true,
  },
  // Human label shown in the UI
  label: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  // Default email subject – supports {{student_name}} placeholder
  default_subject: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  // Full email body template – supports:
  //   {{student_name}}, {{batch}}, {{shortfall_details}}, {{sender_name}}
  default_body: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  // Controls whether this type appears in the modal dropdown
  is_active: {
    type: DataTypes.BOOLEAN,
    defaultValue: true,
  },
  // Controls display order in dropdowns
  sort_order: {
    type: DataTypes.INTEGER,
    defaultValue: 0,
  },
  created_at: {
    type: DataTypes.DATE,
    defaultValue: DataTypes.NOW,
  },
  updated_at: {
    type: DataTypes.DATE,
    defaultValue: DataTypes.NOW,
  },
}, {
  schema: 'app',
  tableName: 'communication_message_types',
  timestamps: false,
});

module.exports = CommunicationMessageType;
