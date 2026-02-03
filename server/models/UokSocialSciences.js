const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const UokSocialSciences = sequelize.define('uok_social_sciences', {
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
    defaultValue: 'UoK - Social Sciences',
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
  tableName: 'uok_social_sciences',
  timestamps: false,
  indexes: [
    { fields: ['student_id'] },
    { fields: ['batch'] },
    { fields: ['academic_year'] },
    { unique: true, fields: ['student_id', 'batch', 'academic_year'] },
  ],
});

module.exports = UokSocialSciences;
