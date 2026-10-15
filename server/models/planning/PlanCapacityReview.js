// server/models/planning/PlanCapacityReview.js
'use strict';

const { DataTypes } = require('sequelize');
const sequelize = require('../../config/connection');

const PlanCapacityReview = sequelize.define('plan_capacity_review', {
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
  batch: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  semester_norm: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  course_code: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  projected_headcount: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  projection_source: {
    type: DataTypes.TEXT,
    allowNull: true,
    validate: {
      isIn: [['PRIOR_CYCLE', 'MANUAL']],
    },
  },
  reconciled: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false,
  },
  reconciled_headcount: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  note: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  reconciled_by: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  reconciled_at: {
    type: DataTypes.DATE,
    allowNull: true,
  },
  updated_at: {
    type: DataTypes.DATE,
    allowNull: false,
    defaultValue: DataTypes.NOW,
  },
}, {
  schema: 'app',
  tableName: 'plan_capacity_review',
  timestamps: false,
  underscored: true,
  indexes: [
    {
      unique: true,
      fields: ['cycle_id', 'batch', 'semester_norm', 'course_code'],
    },
  ],
});

module.exports = PlanCapacityReview;
