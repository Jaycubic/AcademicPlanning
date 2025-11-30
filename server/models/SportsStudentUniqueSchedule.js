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
  },
  coach_name: {
    type: DataTypes.STRING(60),
    allowNull: true,
  },
  sports_course: {
    type: DataTypes.STRING(200),
    allowNull: true,
  },
  student_name: {
    type: DataTypes.STRING(80),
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
    { name: 'idx_sportsstudent_unique_schedule_student_name_trgm', fields: ['student_name'], parser: 'gin_trgm_ops' }, // Note: Requires pg_trgm extension; Sequelize may need custom index definition
    { name: 'idx_sportsstudent_unique_schedule_schedule_gin', fields: ['schedule'] },
    { name: 'sportsstudent_unique_schedule_sports_course', fields: ['sports_course'] },
    { name: 'sportsstudent_unique_schedule_stu_num', fields: ['stu_num'] },
    { name: 'sportsstudent_unique_schedule_student_name', fields: ['student_name'] },
    { name: 'sportsstudent_unique_schedule_time_slot', fields: ['time_slot'] },
    {
      unique: true,
      name: 'uq_sportsstudent_unique_schedule_stu_num_course_term',
      fields: ['stu_num', 'sports_course', 'term'],
    },
  ],
});

module.exports = SportsStudentUniqueSchedule;