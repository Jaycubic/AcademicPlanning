// server/models/planning/PlanSection.js
'use strict';

const { DataTypes } = require('sequelize');
const sequelize = require('../../config/connection');

const PlanSection = sequelize.define('plan_section', {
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
  offering_id: {
    type: DataTypes.INTEGER,
    allowNull: false,
    references: {
      model: 'plan_offering',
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
  course_code: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  seq: {
    type: DataTypes.INTEGER,
    allowNull: false,
  },
  section_id: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  section_letters: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  merged_letters: {
    type: DataTypes.ARRAY(DataTypes.TEXT),
    allowNull: true,
  },
  is_merged: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false,
  },
  capacity: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  enrolled: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0,
  },
  major_attribute: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  minor_attribute: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  remark: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  source: {
    type: DataTypes.TEXT,
    allowNull: false,
    validate: {
      isIn: [['ENGINE', 'COPY_FORWARD', 'MANUAL', 'XLSX']],
    },
  },
  locked: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false,
  },
  status: {
    type: DataTypes.TEXT,
    allowNull: false,
    defaultValue: 'ACTIVE',
    validate: {
      isIn: [['ACTIVE', 'CANCELLED']],
    },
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
  tableName: 'plan_section',
  timestamps: false,
  underscored: true,
  indexes: [
    {
      unique: true,
      fields: ['offering_id', 'seq'],
    },
    {
      name: 'ix_plan_section_cycle',
      fields: ['cycle_id', 'status'],
    },
    {
      name: 'ix_plan_section_offering',
      fields: ['offering_id'],
    },
    {
      name: 'ix_plan_section_sid',
      fields: ['cycle_id', 'section_id'],
    },
  ],
});

module.exports = PlanSection;
