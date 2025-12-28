// server/models/ExperientialLearningShortfall.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const ExperientialLearningShortfall = sequelize.define('experiential_learning_shortfall', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
    allowNull: false,
  },
  student_id: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  student_name: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  batch: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  academic_year: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  year_level: {
    type: DataTypes.INTEGER,
    allowNull: false,
  },
  batch_type: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  missing_programs: {
    type: DataTypes.ARRAY(DataTypes.TEXT),
    allowNull: true,
    defaultValue: [],
  },
  failed_programs: {
    type: DataTypes.ARRAY(DataTypes.TEXT),
    allowNull: true,
    defaultValue: [],
  },
  audit_date: {
    type: DataTypes.DATE,
    allowNull: false,
    defaultValue: DataTypes.NOW,
  },
}, {
  schema: 'app',
  tableName: 'experiential_learning_shortfall',
  timestamps: false,
  indexes: [
    { fields: ['student_id'], name: 'idx_exp_student_id' },
    { fields: ['batch'], name: 'idx_exp_batch' },
    { fields: ['academic_year'], name: 'idx_exp_academic_year' },
    { fields: ['year_level'], name: 'idx_exp_year_level' },
    { unique: true, fields: ['student_id', 'batch', 'academic_year', 'year_level'], name: 'idx_exp_unique' },
  ],
});

module.exports = ExperientialLearningShortfall;