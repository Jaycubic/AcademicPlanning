// server/models/planning/PlanCycle.js
'use strict';

const { DataTypes } = require('sequelize');
const sequelize = require('../../config/connection');

const PlanCycle = sequelize.define('plan_cycle', {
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
  annexure_academic_year: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  workflow_version: {
    type: DataTypes.SMALLINT,
    allowNull: false,
    defaultValue: 1,
  },
  status: {
    type: DataTypes.TEXT,
    allowNull: false,
    defaultValue: 'DRAFT',
    validate: {
      isIn: [['DRAFT', 'DEMAND_READY', 'SECTIONED', 'FACULTY_ENTRY', 'UNDER_REVIEW', 'LOCKED']],
    },
  },
  is_baseline: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false,
  },
  prior_cycle_id: {
    type: DataTypes.INTEGER,
    allowNull: true,
    references: {
      model: 'plan_cycle',
      key: 'id',
    },
  },
  default_capacity: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 40,
  },
  min_tail_ratio: {
    type: DataTypes.DECIMAL(3, 2),
    allowNull: false,
    defaultValue: 0.75,
    get() {
      const raw = this.getDataValue('min_tail_ratio');
      return raw !== null && raw !== undefined ? parseFloat(raw) : null;
    },
  },
  sectioning_strategy: {
    type: DataTypes.TEXT,
    allowNull: false,
    defaultValue: 'FILL_THEN_REBALANCE',
    validate: {
      isIn: [['FILL_THEN_REBALANCE', 'EVEN']],
    },
  },
  workload_credits_per_faculty: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 12,
  },
  config: {
    type: DataTypes.JSONB,
    allowNull: false,
    defaultValue: {},
  },
  created_by: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  locked_at: {
    type: DataTypes.DATE,
    allowNull: true,
  },
  locked_by: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  generation_version: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0,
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
  tableName: 'plan_cycle',
  timestamps: false,
  underscored: true,
});

module.exports = PlanCycle;
