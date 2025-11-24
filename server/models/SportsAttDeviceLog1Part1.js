// server/models/SportsAttDeviceLog1Part1.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const SportsAttDeviceLog1Part1 = sequelize.define('sportsatt_devicelog1part1', {
  local_id: {
    type: DataTypes.BIGINT,
    primaryKey: true,
    autoIncrement: true,
    allowNull: false,
  },
  essl_id: {
    type: DataTypes.STRING(50),
    allowNull: false,
    unique: true,
  },
  student_name: {
    type: DataTypes.STRING(50),
    allowNull: true,
  },
  punch_date: {
    type: DataTypes.STRING(10),
    allowNull: true,
  },
  punch_time: {
    type: DataTypes.STRING(5),
    allowNull: true,
  },
  weekday: {
    type: DataTypes.STRING(30),
    allowNull: true,
  },
  pa: {
    type: DataTypes.STRING(1),
    allowNull: false,
  },
  stu_num: {
    type: DataTypes.STRING(255),
    allowNull: true,
  },
}, {
  schema: 'app',
  tableName: 'sportsatt_devicelog1part1',
  timestamps: true,
  underscored: true,
  indexes: [
    { fields: ['essl_id'] },
    { fields: ['stu_num'] },
    { fields: ['student_name'] },
    { fields: ['punch_date'] },
    { fields: ['pa'] },
    { fields: ['stu_num', 'punch_date'] },
  ],
});

module.exports = SportsAttDeviceLog1Part1;