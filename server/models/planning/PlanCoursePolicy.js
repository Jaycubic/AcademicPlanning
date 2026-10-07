// server/models/planning/PlanCoursePolicy.js
'use strict';

const { DataTypes } = require('sequelize');
const sequelize = require('../../config/connection');

const PlanCoursePolicy = sequelize.define('plan_course_policy', {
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
    allowNull: true,
  },
  course_code: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  area: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  capacity: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  min_tail_ratio: {
    type: DataTypes.DECIMAL(3, 2),
    allowNull: true,
    get() {
      const raw = this.getDataValue('min_tail_ratio');
      return raw !== null && raw !== undefined ? parseFloat(raw) : null;
    },
  },
  balance: {
    type: DataTypes.TEXT,
    allowNull: true,
    validate: {
      isIn: [['EVEN', 'FILL_THEN_REBALANCE']],
    },
  },
  notes: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  created_by: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  updated_at: {
    type: DataTypes.DATE,
    allowNull: false,
    defaultValue: DataTypes.NOW,
  },
}, {
  schema: 'app',
  tableName: 'plan_course_policy',
  timestamps: false,
  underscored: true,
  indexes: [
    {
      unique: true,
      name: 'uq_plan_policy_scope',
      fields: ['cycle_id', 'batch', 'course_code', 'area'],
    },
  ],
});

module.exports = PlanCoursePolicy;
