const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const UokGlobalStudies = sequelize.define('uok_global_studies', {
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
  uok_name: {
    type: DataTypes.TEXT,
    allowNull: false,
    defaultValue: 'UoK - Global Studies',
  },
  count_met: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0,
  },
  shortfall_detail: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  audit_date: {
    type: DataTypes.DATE,
    allowNull: false,
    defaultValue: DataTypes.NOW,
  },
}, {
  schema: 'app',
  tableName: 'uok_global_studies',
  timestamps: false,
  indexes: [
    { fields: ['student_id'] },
    { fields: ['batch'] },
    { fields: ['academic_year'] },
    { unique: true, fields: ['student_id', 'batch', 'academic_year'] },
  ],
});

module.exports = UokGlobalStudies;
