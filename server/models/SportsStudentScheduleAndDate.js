// server/models/SportsStudentScheduleAndDate.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const SportsStudentScheduleAndDate = sequelize.define('sportsstudent_scheduleanddate', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
    allowNull: false,
  },
  coach_name: {
    type: DataTypes.STRING(50),
    allowNull: true,
  },
  sports_course: {
    type: DataTypes.STRING(50),
    allowNull: true,
  },
  stu_num: {
    type: DataTypes.CHAR(10),
    allowNull: false,
  },
  student_name: {
    type: DataTypes.STRING(50),
    allowNull: true,
  },
  day: {
    type: DataTypes.STRING(50),
    allowNull: true,
  },
  date: {
    type: DataTypes.STRING(50),
    allowNull: false,
  },
  term: {
    type: DataTypes.DECIMAL,
    allowNull: true,
  },
  time_slot: {
    type: DataTypes.STRING(50),
    allowNull: true,
  },
}, {
  schema: 'app',
  tableName: 'sportsstudent_scheduleanddate',
  timestamps: true,
  underscored: true,
  indexes: [
    { fields: ['stu_num'] },
    { fields: ['date'] },
    { fields: ['student_name'] },
    { fields: ['sports_course'] },
    { fields: ['time_slot'] },
    { fields: ['stu_num', 'date'] },
    { fields: ['stu_num', 'sports_course'] },
  ],
  uniqueKeys: {
    stu_num_date_unique: {
      fields: ['stu_num', 'date']
    }
  }
});

module.exports = SportsStudentScheduleAndDate;