// server/models/SportsAttendance.js
// Add this new model file to your models directory
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const SportsAttendance = sequelize.define('sports_attendance', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
    allowNull: false,
  },
  stu_num: {
    type: DataTypes.CHAR(10),
    allowNull: false,
  },
  student_name: {
    type: DataTypes.STRING(80),
    allowNull: false,
  },
  sports_course: {
    type: DataTypes.STRING(120),
    allowNull: false,
  },
  coach_name: {
    type: DataTypes.STRING(60),
    allowNull: false,
  },
  term: {
    type: DataTypes.DECIMAL,
    allowNull: false,
  },
  punchdate: {
    type: DataTypes.STRING(10),
    allowNull: false,
  },
  punchtime: {
    type: DataTypes.STRING(5),
    allowNull: true,
  },
  weekday: {
    type: DataTypes.STRING(30),
    allowNull: false,
  },
  attendance: {
    type: DataTypes.CHAR(1),
    allowNull: false,
  },
  grade: {
    type: DataTypes.STRING(5),
    allowNull: true,
  },
}, {
  schema: 'app',
  tableName: 'sports_attendance',
  timestamps: true,
  underscored: true,
  indexes: [
    { name: 'ix_sports_att_stu_num', fields: ['stu_num'] },
    { name: 'ix_sports_att_sports_course', fields: ['sports_course'] },
    { name: 'ix_sports_att_punchdate', fields: ['punchdate'] },
    { name: 'ix_sports_att_attendance', fields: ['attendance'] },
    { name: 'ix_sports_att_grade', fields: ['grade'] },
    {
      name: 'ix_sports_att_stu_num_course_date',
      fields: ['stu_num', 'sports_course', 'punchdate'],
    },
    {
      unique: true,
      name: 'uq_sports_attendance_stu_course_term_date',
      fields: ['stu_num', 'sports_course', 'term', 'punchdate'],
    },
  ],
});

module.exports = SportsAttendance;