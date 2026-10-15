// server/models/planning/PlanElectiveSelection.js
'use strict';

const { DataTypes } = require('sequelize');
const sequelize = require('../../config/connection');

const PlanElectiveSelection = sequelize.define('plan_elective_selection', {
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
  import_id: {
    type: DataTypes.INTEGER,
    allowNull: false,
    references: {
      model: 'plan_elective_import',
      key: 'id',
    },
  },
  student_id: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  batch: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  course_code: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  credits: {
    type: DataTypes.DECIMAL,
    allowNull: true,
  },
  academic_year: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  semester: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  year: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  row_status: {
    type: DataTypes.TEXT,
    allowNull: false,
    defaultValue: 'PENDING',
    validate: {
      isIn: [['PENDING', 'MATCHED', 'NO_STUDENT', 'NOT_ELIGIBLE', 'NEGATIVE_CONFLICT', 'COURSE_DROPPED', 'DUPLICATE', 'INVALID']],
    },
  },
  message: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  allocation_id: {
    type: DataTypes.BIGINT,
    allowNull: true,
  },
  applied: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false,
  },
  raw: {
    type: DataTypes.JSONB,
    allowNull: true,
  },
  created_at: {
    type: DataTypes.DATE,
    allowNull: false,
    defaultValue: DataTypes.NOW,
  },
}, {
  schema: 'app',
  tableName: 'plan_elective_selection',
  timestamps: false,
  underscored: true,
});

module.exports = PlanElectiveSelection;
