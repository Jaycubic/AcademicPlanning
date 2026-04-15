// server/models/EmailConfiguration.js
// Stores admin-configured SMTP sender accounts.
// Multiple accounts can exist; one is marked as default.
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const EmailConfiguration = sequelize.define('email_configuration', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  // A friendly label so admins know which account is which
  label: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  // The Gmail (or other) address used as the sender
  email_user: {
    type: DataTypes.TEXT,
    allowNull: false,
    unique: true,
  },
  // App password / SMTP password – stored in plaintext here;
  // for production consider encrypting with a server-side key.
  email_pass: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  // Display name shown in the "From:" field
  from_name: {
    type: DataTypes.TEXT,
    allowNull: true,
    defaultValue: 'Academic Planning System',
  },
  // Whether this is the currently active/default sender
  is_default: {
    type: DataTypes.BOOLEAN,
    defaultValue: false,
  },
  is_active: {
    type: DataTypes.BOOLEAN,
    defaultValue: true,
  },
  created_by: {
    type: DataTypes.TEXT,
    allowNull: true,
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
  tableName: 'email_configurations',
  timestamps: false,
});

module.exports = EmailConfiguration;
