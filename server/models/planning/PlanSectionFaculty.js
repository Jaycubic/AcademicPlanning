// server/models/planning/PlanSectionFaculty.js
'use strict';

const { DataTypes } = require('sequelize');
const sequelize = require('../../config/connection');

const PlanSectionFaculty = sequelize.define('plan_section_faculty', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
    allowNull: false,
  },
  section_pk: {
    type: DataTypes.INTEGER,
    allowNull: false,
    references: {
      model: 'plan_section',
      key: 'id',
    },
  },
  role: {
    type: DataTypes.TEXT,
    allowNull: false,
    validate: {
      isIn: [['PRIMARY', 'SECONDARY']],
    },
  },
  faculty_id: {
    type: DataTypes.INTEGER,
    allowNull: true,
    references: {
      model: 'faculty',
      key: 'id',
    },
  },
  faculty_name_raw: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  is_tbd: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false,
  },
  is_new: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false,
  },
  employment_type: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  credits: {
    type: DataTypes.DECIMAL(4, 1),
    allowNull: true,
    get() {
      const raw = this.getDataValue('credits');
      return raw !== null && raw !== undefined ? parseFloat(raw) : null;
    },
  },
  assigned_by: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  assigned_at: {
    type: DataTypes.DATE,
    allowNull: false,
    defaultValue: DataTypes.NOW,
  },
}, {
  schema: 'app',
  tableName: 'plan_section_faculty',
  timestamps: false,
  underscored: true,
  indexes: [
    {
      unique: true,
      fields: ['section_pk', 'role'],
    },
    {
      name: 'ix_plan_sf_faculty',
      fields: ['faculty_id'],
    },
  ],
});

module.exports = PlanSectionFaculty;
