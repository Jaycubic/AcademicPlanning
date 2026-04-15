// server/models/StudentCommunicationLog.js
// Every email sent to a student is recorded here permanently.
// This is the core memory system for the Communication Dashboard.
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const StudentCommunicationLog = sequelize.define('student_communication_log', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  student_id: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  student_name: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  batch: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  // The audit snapshot this email relates to
  snapshot_id: {
    type: DataTypes.UUID,
    allowNull: false,
    references: {
      model: { tableName: 'audit_snapshots', schema: 'app' },
      key: 'id',
    },
  },
  // FK to communication_message_types.code (TEXT key for readability)
  message_type_code: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  message_type_label: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  // Final rendered subject (after placeholder substitution)
  email_subject: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  // Final rendered body HTML
  email_body: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  // Whether shortfall text was injected into this email
  shortfall_included: {
    type: DataTypes.BOOLEAN,
    defaultValue: false,
  },
  shortfall_text: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  // Who sent the email (username from session)
  sender: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  // Which email_configuration.id was used to send
  email_config_id: {
    type: DataTypes.UUID,
    allowNull: true,
    references: {
      model: { tableName: 'email_configurations', schema: 'app' },
      key: 'id',
    },
  },
  sender_email: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  recipient_email: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  // sent | failed | pending
  delivery_status: {
    type: DataTypes.TEXT,
    defaultValue: 'pending',
  },
  // Error message if delivery_status is 'failed'
  delivery_error: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  sent_at: {
    type: DataTypes.DATE,
    allowNull: true,
  },
  created_at: {
    type: DataTypes.DATE,
    defaultValue: DataTypes.NOW,
  },
}, {
  schema: 'app',
  tableName: 'student_communication_logs',
  timestamps: false,
});

module.exports = StudentCommunicationLog;
