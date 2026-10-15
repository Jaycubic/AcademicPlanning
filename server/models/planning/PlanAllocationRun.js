// server/models/planning/PlanAllocationRun.js
'use strict';

const { DataTypes } = require('sequelize');
const sequelize = require('../../config/connection');

const PlanAllocationRun = sequelize.define('plan_allocation_run', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
    allowNull: false,
  },
  cycle_id: {
    type: DataTypes.INTEGER,
    allowNull: false,
    references: {
      model: 'plan_cycle',
      key: 'id',
    },
  },
  status: {
    type: DataTypes.TEXT,
    allowNull: false,
    defaultValue: 'QUEUED',
    validate: {
      isIn: [['QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED']],
    },
  },
  params: {
    type: DataTypes.JSONB,
    allowNull: false,
    defaultValue: {},
  },
  stats: {
    type: DataTypes.JSONB,
    allowNull: false,
    defaultValue: {},
  },
  error: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  job_id: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  requested_by: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  started_at: {
    type: DataTypes.DATE,
    allowNull: true,
  },
  finished_at: {
    type: DataTypes.DATE,
    allowNull: true,
  },
  created_at: {
    type: DataTypes.DATE,
    allowNull: false,
    defaultValue: DataTypes.NOW,
  },
}, {
  schema: 'app',
  tableName: 'plan_allocation_run',
  timestamps: false,
  underscored: true,
});

module.exports = PlanAllocationRun;
