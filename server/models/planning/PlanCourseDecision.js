// server/models/planning/PlanCourseDecision.js
'use strict';

const { DataTypes } = require('sequelize');
const sequelize = require('../../config/connection');

const PlanCourseDecision = sequelize.define('plan_course_decision', {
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
  decision: {
    type: DataTypes.TEXT,
    allowNull: false,
    validate: {
      isIn: [['ACTIVE', 'DROPPED', 'FROZEN']],
    },
  },
  reason_code: {
    type: DataTypes.TEXT,
    allowNull: true,
    validate: {
      isIn: [['FACULTY_DISCUSSION', 'LOW_ENROLMENT', 'CURRICULUM', 'NO_FACULTY', 'OTHER']],
    },
  },
  reason: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  decided_by: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  decided_at: {
    type: DataTypes.DATE,
    allowNull: false,
    defaultValue: DataTypes.NOW,
  },
}, {
  schema: 'app',
  tableName: 'plan_course_decision',
  timestamps: false,
  underscored: true,
  indexes: [
    {
      unique: true,
      fields: ['cycle_id', 'batch', 'semester_norm', 'course_code'],
    },
  ],
});

module.exports = PlanCourseDecision;
