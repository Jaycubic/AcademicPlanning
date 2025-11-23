// server/models/SportsStudentUniqueSchedule.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const SportsStudentUniqueSchedule = sequelize.define('sportsstudent_unique_schedule', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
    allowNull: false,
  },
  stu_num: {
    type: DataTypes.CHAR(10),
    allowNull: false,
    unique: true,
  },
  coach_name: {
    type: DataTypes.STRING(50),
    allowNull: true,
  },
  sports_course: {
    type: DataTypes.STRING(50),
    allowNull: true,
  },
  student_name: {
    type: DataTypes.STRING(50),
    allowNull: true,
  },
  term: {
    type: DataTypes.DECIMAL,
    allowNull: true,
  },
  time_slot: {
    type: DataTypes.STRING(50),
    allowNull: true,
  },
  schedule: {
    type: DataTypes.JSONB,
    allowNull: true,
  },
}, {
  schema: 'app',
  tableName: 'sportsstudent_unique_schedule',
  timestamps: true,
  underscored: true,
  indexes: [
    { fields: ['stu_num'] },
    { fields: ['student_name'] },
    { fields: ['sports_course'] },
    { fields: ['time_slot'] },
  ],
  uniqueKeys: {
    stu_num_unique: {
      fields: ['stu_num']
    }
  }
});

module.exports = SportsStudentUniqueSchedule;