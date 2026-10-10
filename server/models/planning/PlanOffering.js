// server/models/planning/PlanOffering.js
'use strict';

const { DataTypes } = require('sequelize');
const sequelize = require('../../config/connection');

const PlanOffering = sequelize.define('plan_offering', {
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
  semester: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  semester_unit: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  semester_no: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  course_code: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  course_title: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  credits: {
    type: DataTypes.DECIMAL(4, 1),
    allowNull: false,
    get() {
      const raw = this.getDataValue('credits');
      return raw !== null && raw !== undefined ? parseFloat(raw) : null;
    },
  },
  area: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  department: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  school: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  department_id: {
    type: DataTypes.INTEGER,
    allowNull: true,
    references: {
      model: 'department',
      key: 'id',
    },
  },
  school_id: {
    type: DataTypes.INTEGER,
    allowNull: true,
    references: {
      model: 'school',
      key: 'id',
    },
  },
  major_attribute: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  minor_attribute: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  demand_count: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0,
  },
  major_demand: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0,
  },
  secondary_major_demand: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0,
  },
  minor_demand: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0,
  },
  capacity_resolved: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  sessions: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  source: {
    type: DataTypes.TEXT,
    allowNull: false,
    validate: {
      isIn: [['DEMAND', 'COPY_FORWARD', 'MANUAL', 'XLSX']],
    },
  },
  status: {
    type: DataTypes.TEXT,
    allowNull: false,
    defaultValue: 'ACTIVE',
    validate: {
      isIn: [['ACTIVE', 'CANCELLED']],
    },
  },
  flags: {
    type: DataTypes.JSONB,
    allowNull: false,
    defaultValue: {},
  },
  split_plan: {
    type: DataTypes.JSONB,
    allowNull: true,
  },
  annexure_id: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  revision: {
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
  tableName: 'plan_offering',
  timestamps: false,
  underscored: true,
  indexes: [
    {
      unique: true,
      fields: ['cycle_id', 'batch', 'semester', 'course_code'],
    },
    {
      name: 'ix_plan_offering_cycle_dept',
      fields: ['cycle_id', 'department_id'],
    },
    {
      name: 'ix_plan_offering_cycle_code',
      fields: ['cycle_id', 'course_code'],
    },
  ],
});

module.exports = PlanOffering;
