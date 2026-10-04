// server/models/planning/PlanSectionIdRule.js
'use strict';

const { DataTypes } = require('sequelize');
const sequelize = require('../../config/connection');

const PlanSectionIdRule = sequelize.define('plan_section_id_rule', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
    allowNull: false,
  },
  priority: {
    type: DataTypes.INTEGER,
    allowNull: false,
  },
  batch_regex: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  unit_regex: {
    type: DataTypes.TEXT,
    allowNull: false,
    defaultValue: '.*',
  },
  program_prefix: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  unit_token: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  number_mode: {
    type: DataTypes.TEXT,
    allowNull: false,
    validate: {
      isIn: [['FROM_SEMESTER', 'FIXED']],
    },
  },
  fixed_number: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  enabled: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: true,
  },
  notes: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
}, {
  schema: 'app',
  tableName: 'plan_section_id_rule',
  timestamps: false,
  underscored: true,
});

module.exports = PlanSectionIdRule;
