// server/models/planning/PlanSubmission.js
'use strict';

const { DataTypes } = require('sequelize');
const sequelize = require('../../config/connection');

const PlanSubmission = sequelize.define('plan_submission', {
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
  department_id: {
    type: DataTypes.INTEGER,
    allowNull: false,
    references: {
      model: 'department',
      key: 'id',
    },
  },
  status: {
    type: DataTypes.TEXT,
    allowNull: false,
    defaultValue: 'OPEN',
    validate: {
      isIn: [['OPEN', 'SUBMITTED', 'RETURNED', 'APPROVED']],
    },
  },
  submitted_by: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  submitted_at: {
    type: DataTypes.DATE,
    allowNull: true,
  },
  reviewed_by: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  reviewed_at: {
    type: DataTypes.DATE,
    allowNull: true,
  },
  review_note: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  completeness: {
    type: DataTypes.JSONB,
    allowNull: false,
    defaultValue: {},
  },
}, {
  schema: 'app',
  tableName: 'plan_submission',
  timestamps: false,
  underscored: true,
  indexes: [
    {
      unique: true,
      fields: ['cycle_id', 'department_id'],
    },
  ],
});

module.exports = PlanSubmission;
