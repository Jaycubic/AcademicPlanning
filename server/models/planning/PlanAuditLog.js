// server/models/planning/PlanAuditLog.js
'use strict';

const { DataTypes } = require('sequelize');
const sequelize = require('../../config/connection');

const PlanAuditLog = sequelize.define('plan_audit_log', {
  id: {
    type: DataTypes.BIGINT,
    primaryKey: true,
    autoIncrement: true,
    allowNull: false,
  },
  cycle_id: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  entity: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  entity_id: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  action: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  before: {
    type: DataTypes.JSONB,
    allowNull: true,
  },
  after: {
    type: DataTypes.JSONB,
    allowNull: true,
  },
  user_id: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  username: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  change_set_id: {
    type: DataTypes.UUID,
    allowNull: true,
  },
  reason: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  operation_type: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  metadata: {
    type: DataTypes.JSONB,
    allowNull: false,
    defaultValue: {},
  },
  created_at: {
    type: DataTypes.DATE,
    allowNull: false,
    defaultValue: DataTypes.NOW,
  },
}, {
  schema: 'app',
  tableName: 'plan_audit_log',
  timestamps: false,
  underscored: true,
  indexes: [
    {
      name: 'ix_plan_audit_cycle',
      fields: ['cycle_id', { attribute: 'created_at', order: 'DESC' }],
    },
  ],
});

module.exports = PlanAuditLog;
