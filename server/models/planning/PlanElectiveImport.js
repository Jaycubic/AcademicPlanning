// server/models/planning/PlanElectiveImport.js
'use strict';

const { DataTypes } = require('sequelize');
const sequelize = require('../../config/connection');

const PlanElectiveImport = sequelize.define('plan_elective_import', {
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
  source: {
    type: DataTypes.TEXT,
    allowNull: false,
    validate: {
      isIn: [['GOOGLE_SHEET', 'XLSX']],
    },
  },
  status: {
    type: DataTypes.TEXT,
    allowNull: false,
    defaultValue: 'STAGED',
    validate: {
      isIn: [['STAGED', 'COMMITTED', 'DISCARDED']],
    },
  },
  row_count: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0,
  },
  summary: {
    type: DataTypes.JSONB,
    allowNull: false,
    defaultValue: {},
  },
  created_by: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  created_at: {
    type: DataTypes.DATE,
    allowNull: false,
    defaultValue: DataTypes.NOW,
  },
  committed_by: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  committed_at: {
    type: DataTypes.DATE,
    allowNull: true,
  },
}, {
  schema: 'app',
  tableName: 'plan_elective_import',
  timestamps: false,
  underscored: true,
});

module.exports = PlanElectiveImport;
