// server/models/ClassroomMaster.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const ClassroomMaster = sequelize.define('classroom_master', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
    allowNull: false,
  },
  building_name: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  classroom_code: {
    type: DataTypes.TEXT,
    allowNull: false,
    unique: true,
  },
  classroom_desc: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  capacity: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  classroom_type: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
}, {
  schema: 'app',
  tableName: 'classroom_master',
  timestamps: true,
  underscored: true,
  indexes: [
    { fields: ['classroom_code'] },
    { fields: ['building_name'] },
    { fields: ['classroom_type'] },
    { fields: ['capacity'] },
    { fields: ['building_name', 'classroom_code'] },
  ],
});

module.exports = ClassroomMaster;