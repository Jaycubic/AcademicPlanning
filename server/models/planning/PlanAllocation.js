// server/models/planning/PlanAllocation.js
'use strict';

const { DataTypes } = require('sequelize');
const sequelize = require('../../config/connection');

const PlanAllocation = sequelize.define('plan_allocation', {
  id: {
    type: DataTypes.BIGINT,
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
  run_id: {
    type: DataTypes.INTEGER,
    allowNull: true,
    references: {
      model: 'plan_allocation_run',
      key: 'id',
    },
  },
  student_id: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  student_name: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  batch: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  academic_year: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  semester: {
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
  course_title: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  credits: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  annexure_id: {
    type: DataTypes.INTEGER,
    allowNull: false,
  },
  attribute: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  category: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  area: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  department: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  // Annexure short_name: MjCo / MjEl / MnCo / MnEl (major|minor core|elective) or another Annexure code.
  short_name: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  student_major: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  student_secondary_major: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  student_minor: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  alloc_class: {
    type: DataTypes.TEXT,
    allowNull: false,
    validate: {
      isIn: [['CORE', 'ELECTIVE']],
    },
  },
  source_type: {
    type: DataTypes.TEXT,
    allowNull: false,
    validate: {
      isIn: [['MAJOR', 'SECONDARY_MAJOR', 'MINOR', 'BATCH_WIDE']],
    },
  },
  status: {
    type: DataTypes.TEXT,
    allowNull: false,
    validate: {
      isIn: [['ALLOCATED', 'ELIGIBLE', 'SELECTED', 'FORCED', 'BLOCKED_NEGATIVE', 'REMOVED']],
    },
  },
  status_reason: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  conflict_with: {
    type: DataTypes.ARRAY(DataTypes.TEXT),
    allowNull: false,
    defaultValue: [],
  },
  conflict_ack: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false,
  },
  locked: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false,
  },
  selection_id: {
    type: DataTypes.BIGINT,
    allowNull: true,
  },
  decided_by: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  decided_at: {
    type: DataTypes.DATE,
    allowNull: true,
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
  tableName: 'plan_allocation',
  timestamps: false,
  underscored: true,
  indexes: [
    {
      unique: true,
      fields: ['cycle_id', 'student_id', 'annexure_id'],
    },
  ],
});

module.exports = PlanAllocation;
