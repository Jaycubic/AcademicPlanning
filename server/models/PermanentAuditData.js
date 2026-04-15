// server/models/PermanentAuditData.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const PermanentAuditData = sequelize.define('permanent_audit_data', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
  },
  snapshot_id: {
    type: DataTypes.UUID,
    allowNull: false,
    references: {
      model: 'audit_snapshots',
      key: 'id',
    },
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
  student_email: {
    type: DataTypes.TEXT,
    allowNull: true,  // always populated if student exists in StudentData
  },
  father_email: {
    type: DataTypes.TEXT,
    allowNull: true,  // may be null if not in StudentData
  },
  mother_email: {
    type: DataTypes.TEXT,
    allowNull: true,  // may be null if not in StudentData
  },
  foundation_core_shortfall: {
    type: DataTypes.JSONB,
    allowNull: true,
  },
  experiential_learning_shortfall: {
    type: DataTypes.JSONB,
    allowNull: true,
  },
  cumulative_gpa: {
    type: DataTypes.DECIMAL(4, 2),
    allowNull: true,
  },
  specialization_major_shortfall: {
    type: DataTypes.JSONB,
    allowNull: true,
  },
  specialization_minor_shortfall: {
    type: DataTypes.JSONB,
    allowNull: true,
  },
  sports_shortfall: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  uok_shortfall_combined_detail: {
    type: DataTypes.JSONB,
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
  tableName: 'permanent_audit_data',
  timestamps: false,
});

module.exports = PermanentAuditData;
