// server/models/StudentMaster.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');
const StudentMaster = sequelize.define('student_master', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
    allowNull: false,
  },
  salutation: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  first_name: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  last_name: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  contact_id: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  email: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  mobile_number: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  cvue_studentno: {
    type: DataTypes.TEXT,
    allowNull: false,
    unique: true,
  },
  program_version: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  residency_category: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  contact_city: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  religion: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  international_student: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false,
  },
  nationality: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  withdraw_req_date: {
    type: DataTypes.DATEONLY,
    allowNull: true,
  },
  withdrawn_reason: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  withdrawn_comment: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  withdrawn: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false,
  },
  gender: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  contact_state: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  residence_state: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  student_batch: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
}, {
  schema: 'app',
  tableName: 'student_master',
  timestamps: true,
  underscored: true,
  indexes: [
    { fields: ['cvue_studentno'] },
    { fields: ['email'] },
    { fields: ['first_name'] },
    { fields: ['last_name'] },
    { fields: ['student_batch'] },
    { fields: ['program_version'] },
    { fields: ['residency_category'] },
    { fields: ['gender'] },
    { fields: ['withdrawn'] },
    { fields: ['student_batch', 'first_name'] },
  ],
});
module.exports = StudentMaster;