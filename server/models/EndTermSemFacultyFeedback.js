// server/models/EndTermSemFacultyFeedback.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const EndTermSemFacultyFeedback = sequelize.define('end_term_sem_faculty_feedback', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
    allowNull: false,
  },
  term: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  booked_places: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  course_offering: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  credits: {
    type: DataTypes.INTEGER,
    allowNull: false,
  },
  q1: {
    type: DataTypes.FLOAT,
    allowNull: true,
  },
  q2: {
    type: DataTypes.FLOAT,
    allowNull: true,
  },
  q3: {
    type: DataTypes.FLOAT,
    allowNull: true,
  },
  q4: {
    type: DataTypes.FLOAT,
    allowNull: true,
  },
  q5: {
    type: DataTypes.FLOAT,
    allowNull: true,
  },
  q6: {
    type: DataTypes.FLOAT,
    allowNull: true,
  },
  q7: {
    type: DataTypes.FLOAT,
    allowNull: true,
  },
  q8: {
    type: DataTypes.FLOAT,
    allowNull: true,
  },
  q9: {
    type: DataTypes.FLOAT,
    allowNull: true,
  },
  q10: {
    type: DataTypes.FLOAT,
    allowNull: true,
  },
  q11: {
    type: DataTypes.FLOAT,
    allowNull: true,
  },
  q12: {
    type: DataTypes.FLOAT,
    allowNull: true,
  },
  q13: {
    type: DataTypes.FLOAT,
    allowNull: true,
  },
  q14: {
    type: DataTypes.FLOAT,
    allowNull: true,
  },
  q15: {
    type: DataTypes.FLOAT,
    allowNull: true,
  },
  q16: {
    type: DataTypes.FLOAT,
    allowNull: true,
  },
  q17: {
    type: DataTypes.FLOAT,
    allowNull: true,
  },
  q18: {
    type: DataTypes.FLOAT,
    allowNull: true,
  },
  q19: {
    type: DataTypes.FLOAT,
    allowNull: true,
  },
  q20: {
    type: DataTypes.FLOAT,
    allowNull: true,
  },
  q21: {
    type: DataTypes.FLOAT,
    allowNull: true,
  },
  q22: {
    type: DataTypes.FLOAT,
    allowNull: true,
  },
  department_account_name: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  pf_visiting: {
    type: DataTypes.BOOLEAN,
    allowNull: true,
  },
  primary_faculty_full_name: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  primary_endterm_instructor_average: {
    type: DataTypes.FLOAT,
    allowNull: true,
  },
  primary_endterm_course_average: {
    type: DataTypes.FLOAT,
    allowNull: true,
  },
  primary_endterm_response_count: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  primary_faculty_credits: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  primary_instructor_calc_1: {
    type: DataTypes.FLOAT,
    allowNull: true,
  },
  primary_instructor_calc_2: {
    type: DataTypes.FLOAT,
    allowNull: true,
  },
  primary_instructor_weighted_average: {
    type: DataTypes.FLOAT,
    allowNull: true,
  },
  sf_visiting: {
    type: DataTypes.BOOLEAN,
    allowNull: true,
  },
  secondary_faculty_full_name: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  secondary_endterm_instructor_average: {
    type: DataTypes.FLOAT,
    allowNull: true,
  },
  secondary_endterm_course_average: {
    type: DataTypes.FLOAT,
    allowNull: true,
  },
  secondary_endterm_response_count: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  secondary_faculty_credits: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  secondary_instructor_calc_1: {
    type: DataTypes.FLOAT,
    allowNull: true,
  },
  secondary_instructor_calc_2: {
    type: DataTypes.FLOAT,
    allowNull: true,
  },
  secondary_instructor_weighted_average: {
    type: DataTypes.FLOAT,
    allowNull: true,
  },
  tf_visiting: {
    type: DataTypes.BOOLEAN,
    allowNull: true,
  },
  third_faculty_full_name: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  third_endterm_instructor_average: {
    type: DataTypes.FLOAT,
    allowNull: true,
  },
  third_endterm_course_average: {
    type: DataTypes.FLOAT,
    allowNull: true,
  },
  third_endterm_response_count: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  third_faculty_credits: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  third_instructor_calc_1: {
    type: DataTypes.FLOAT,
    allowNull: true,
  },
  third_instructor_calc_2: {
    type: DataTypes.FLOAT,
    allowNull: true,
  },
  third_instructor_weighted_average: {
    type: DataTypes.FLOAT,
    allowNull: true,
  },
  ff_visiting: {
    type: DataTypes.BOOLEAN,
    allowNull: true,
  },
  fourth_faculty_full_name: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  fourth_endterm_course_average: {
    type: DataTypes.FLOAT,
    allowNull: true,
  },
  fourth_endterm_instructor_average: {
    type: DataTypes.FLOAT,
    allowNull: true,
  },
  fourth_endterm_response_count: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  fourth_faculty_credits: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  fourth_instructor_calc_1: {
    type: DataTypes.FLOAT,
    allowNull: true,
  },
  fourth_instructor_calc_2: {
    type: DataTypes.FLOAT,
    allowNull: true,
  },
  fourth_instructor_weighted_average: {
    type: DataTypes.FLOAT,
    allowNull: true,
  },
  comments: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
}, {
  schema: 'app',
  tableName: 'end_term_sem_faculty_feedback',
  timestamps: true,
  createdAt: 'created_at',
  updatedAt: 'updated_at',
  indexes: [
    { fields: ['term'] },
    { fields: ['course_offering'] },
    { fields: ['department_account_name'] },
    { fields: ['primary_faculty_full_name'] },
    { fields: ['term', 'course_offering'] },
    { fields: ['department_account_name', 'term'] },
  ],
});

module.exports = EndTermSemFacultyFeedback;