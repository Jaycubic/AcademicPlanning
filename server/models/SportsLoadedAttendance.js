// server/models/SportsLoadedAttendance.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

/**
 * Model for sports attendance loaded manually from Google Sheet ("LoadSportsAttendance").
 * Used for courses conducted off-campus or outside the university where biometric logs are absent.
 * 
 * Background intelligence reads course setup schedules and predicts calendar dates
 * so that raw attendance, consolidated reports, and UI calendars align seamlessly.
 */
const SportsLoadedAttendance = sequelize.define('sports_loaded_attendance', {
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
    allowNull: true,
  },
  sports_course: {
    type: DataTypes.STRING(120),
    allowNull: false,
  },
  term: {
    type: DataTypes.DECIMAL,
    allowNull: false,
    defaultValue: 1,
  },
  coach_name: {
    type: DataTypes.STRING(60),
    allowNull: true,
  },
  attended_count: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0,
  },
  absent_count: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0,
  },
  total_sessions: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0,
  },
  attendance_percentage: {
    type: DataTypes.DECIMAL(5, 2),
    allowNull: false,
    defaultValue: 0.0,
  },
  calculated_grade: {
    type: DataTypes.STRING(5),
    allowNull: false,
    defaultValue: 'U',
  },
  is_active: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: true,
  },
  synced_by: {
    type: DataTypes.STRING(100),
    allowNull: true,
    defaultValue: 'GoogleSheet',
  },
  synced_at: {
    type: DataTypes.DATE,
    allowNull: true,
    defaultValue: DataTypes.NOW,
  },
}, {
  schema: 'app',
  tableName: 'sports_loaded_attendance',
  timestamps: true,
  underscored: true,
  indexes: [
    { name: 'ix_sports_loaded_att_stu_num', fields: ['stu_num'] },
    { name: 'ix_sports_loaded_att_course', fields: ['sports_course'] },
    { name: 'ix_sports_loaded_att_active', fields: ['is_active'] },
    {
      unique: true,
      name: 'uq_sports_loaded_att_stu_course_term',
      fields: ['stu_num', 'sports_course', 'term'],
    },
  ],
});

module.exports = SportsLoadedAttendance;
