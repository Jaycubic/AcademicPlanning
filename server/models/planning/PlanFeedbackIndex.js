// server/models/planning/PlanFeedbackIndex.js
'use strict';

const { DataTypes } = require('sequelize');
const sequelize = require('../../config/connection');

const PlanFeedbackIndex = sequelize.define('plan_feedback_index', {
  id: {
    type: DataTypes.BIGINT,
    primaryKey: true,
    autoIncrement: true,
    allowNull: false,
  },
  faculty_norm: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  faculty_name_raw: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  slot: {
    type: DataTypes.TEXT,
    allowNull: false,
    validate: {
      isIn: [['PRIMARY', 'SECONDARY', 'THIRD', 'FOURTH']],
    },
  },
  term: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  term_sort: {
    type: DataTypes.INTEGER,
    allowNull: false,
  },
  course_offering: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  course_code: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  instructor_avg: {
    type: DataTypes.DOUBLE,
    allowNull: true,
  },
  course_avg: {
    type: DataTypes.DOUBLE,
    allowNull: true,
  },
  responses: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  weighted_avg: {
    type: DataTypes.DOUBLE,
    allowNull: true,
  },
  credits: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  source_row_id: {
    type: DataTypes.INTEGER,
    allowNull: false,
  },
  built_at: {
    type: DataTypes.DATE,
    allowNull: false,
    defaultValue: DataTypes.NOW,
  },
}, {
  schema: 'app',
  tableName: 'plan_feedback_index',
  timestamps: false,
  underscored: true,
  indexes: [
    {
      name: 'ix_pfi_norm_term',
      fields: ['faculty_norm', { attribute: 'term_sort', order: 'DESC' }],
    },
    {
      name: 'ix_pfi_course',
      fields: ['course_code', 'faculty_norm'],
    },
  ],
});

module.exports = PlanFeedbackIndex;
