// server/models/planning/PlanMasterAlias.js
'use strict';

const { DataTypes } = require('sequelize');
const sequelize = require('../../config/connection');

const PlanMasterAlias = sequelize.define('plan_master_alias', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
    allowNull: false,
  },
  kind: {
    type: DataTypes.TEXT,
    allowNull: false,
    validate: {
      isIn: [['DEPARTMENT', 'AREA']],
    },
  },
  alias_norm: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  raw_example: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  target_id: {
    type: DataTypes.INTEGER,
    allowNull: false,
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
}, {
  schema: 'app',
  tableName: 'plan_master_alias',
  timestamps: false,
  underscored: true,
  indexes: [
    {
      unique: true,
      fields: ['kind', 'alias_norm'],
    },
  ],
});

module.exports = PlanMasterAlias;
