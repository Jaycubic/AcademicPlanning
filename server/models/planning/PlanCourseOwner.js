// server/models/planning/PlanCourseOwner.js
'use strict';

const { DataTypes } = require('sequelize');
const sequelize = require('../../config/connection');

const PlanCourseOwner = sequelize.define('plan_course_owner', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
    allowNull: false,
  },
  course_code: {
    type: DataTypes.TEXT,
    allowNull: false,
    unique: true,
  },
  area: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  department: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  school: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  area_id: {
    type: DataTypes.INTEGER,
    allowNull: true,
    references: {
      model: 'area',
      key: 'id',
    },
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
  source: {
    type: DataTypes.TEXT,
    allowNull: false,
    defaultValue: 'XLSX',
  },
  updated_at: {
    type: DataTypes.DATE,
    allowNull: false,
    defaultValue: DataTypes.NOW,
  },
}, {
  schema: 'app',
  tableName: 'plan_course_owner',
  timestamps: false,
  underscored: true,
});

module.exports = PlanCourseOwner;
