// server/models/planning/PlanStageState.js
'use strict';

const { DataTypes } = require('sequelize');
const sequelize = require('../../config/connection');

const PlanStageState = sequelize.define('plan_stage_state', {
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
  stage_key: {
    type: DataTypes.TEXT,
    allowNull: false,
    validate: {
      isIn: [['SETUP', 'CROSSLIST', 'ALLOCATION', 'COURSE_REVIEW', 'ELECTIVES', 'CAPACITY', 'SECTIONING', 'FACULTY', 'FINAL']],
    },
  },
  status: {
    type: DataTypes.TEXT,
    allowNull: false,
    defaultValue: 'NOT_STARTED',
    validate: {
      isIn: [['NOT_STARTED', 'IN_PROGRESS', 'COMPLETED', 'REOPENED']],
    },
  },
  data_version: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0,
  },
  upstream_versions: {
    type: DataTypes.JSONB,
    allowNull: false,
    defaultValue: {},
  },
  started_at: {
    type: DataTypes.DATE,
    allowNull: true,
  },
  started_by: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  completed_at: {
    type: DataTypes.DATE,
    allowNull: true,
  },
  completed_by: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  reopened_at: {
    type: DataTypes.DATE,
    allowNull: true,
  },
  reopened_by: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  note: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  updated_at: {
    type: DataTypes.DATE,
    allowNull: false,
    defaultValue: DataTypes.NOW,
  },
}, {
  schema: 'app',
  tableName: 'plan_stage_state',
  timestamps: false,
  underscored: true,
  indexes: [
    {
      unique: true,
      fields: ['cycle_id', 'stage_key'],
    },
  ],
});

module.exports = PlanStageState;
