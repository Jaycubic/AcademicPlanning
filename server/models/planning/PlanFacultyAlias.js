// server/models/planning/PlanFacultyAlias.js
'use strict';

const { DataTypes } = require('sequelize');
const sequelize = require('../../config/connection');

const PlanFacultyAlias = sequelize.define('plan_faculty_alias', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
    allowNull: false,
  },
  alias_norm: {
    type: DataTypes.TEXT,
    allowNull: false,
    unique: true,
  },
  faculty_id: {
    type: DataTypes.INTEGER,
    allowNull: false,
    references: {
      model: 'faculty',
      key: 'id',
    },
  },
  confirmed_by: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  created_at: {
    type: DataTypes.DATE,
    allowNull: false,
    defaultValue: DataTypes.NOW,
  },
}, {
  schema: 'app',
  tableName: 'plan_faculty_alias',
  timestamps: false,
  underscored: true,
});

module.exports = PlanFacultyAlias;
