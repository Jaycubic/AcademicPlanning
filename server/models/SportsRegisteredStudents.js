// server/models/SportsRegisteredStudents.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const SportsRegisteredStudents = sequelize.define('sports_registered_students', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
    allowNull: false,
  },
  sports_course: {
    type: DataTypes.STRING(120),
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
  coach_name: {
    type: DataTypes.STRING(60),
    allowNull: false,
  },
  term: {
    type: DataTypes.DECIMAL,
    allowNull: false,
  },
  add_drop_date: {
    type: DataTypes.STRING(50),
    allowNull: true,
  },
}, {
  schema: 'app',
  tableName: 'sports_registered_students',
  timestamps: true,
  underscored: true,
  indexes: [
    { name: 'ix_sports_reg_coach_name', fields: ['coach_name'] },
    { name: 'ix_sports_reg_sports_course', fields: ['sports_course'] },
    { name: 'ix_sports_reg_stu_num', fields: ['stu_num'] },
    { name: 'ix_sports_reg_student_name_trgm', fields: ['student_name'], parser: 'gin_trgm_ops' }, // Note: Requires pg_trgm extension; Sequelize may need custom index definition
    { name: 'ix_sports_reg_term', fields: ['term'] },
    {
      unique: true,
      name: 'uq_sports_reg_student_course_term',
      fields: ['stu_num', 'sports_course', 'term'],
    },
  ],
});

module.exports = SportsRegisteredStudents;