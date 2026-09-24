// server/models/SportsMasterClassAttendanceBoost.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

/**
 * MasterClass Attendance Boost ledger
 * 
 * Materialized attendance boost row computed from biometric punches.
 * attended is true only if biometric punch in sportsatt_devicelog1part1 matched
 * the event date and was within [start_time, end_time].
 */
const SportsMasterClassAttendanceBoost = sequelize.define('sports_masterclass_attendance_boost', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
    allowNull: false,
  },
  registration_id: {
    type: DataTypes.INTEGER,
    allowNull: false,
    unique: true,
  },
  event_uid: {
    type: DataTypes.STRING(20),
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
  boosted_sport_course: {
    type: DataTypes.STRING(120),
    allowNull: false,
  },
  term: {
    type: DataTypes.DECIMAL,
    allowNull: false,
  },
  event_date: {
    type: DataTypes.STRING(10),
    allowNull: false,
    comment: 'DD-MM-YYYY format matching sports_attendance convention',
  },
  event_name: {
    type: DataTypes.STRING(150),
    allowNull: false,
  },
  matched_punch_time: {
    type: DataTypes.STRING(5),
    allowNull: true,
  },
  attended: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false,
  },
  boost_percentage: {
    type: DataTypes.DECIMAL(5, 2),
    allowNull: false,
    defaultValue: 10.00,
  },
  computed_at: {
    type: DataTypes.DATE,
    allowNull: true,
    defaultValue: DataTypes.NOW,
  },
}, {
  schema: 'app',
  tableName: 'sports_masterclass_attendance_boost',
  timestamps: true,
  underscored: true,
  indexes: [
    { name: 'ix_masterclass_boost_stu_num', fields: ['stu_num'] },
    {
      name: 'ix_masterclass_boost_stu_course_term',
      fields: ['stu_num', 'boosted_sport_course', 'term'],
    },
    { name: 'ix_masterclass_boost_attended', fields: ['attended'] },
    {
      name: 'uq_masterclass_boost_registration',
      unique: true,
      fields: ['registration_id'],
    },
  ],
});

module.exports = SportsMasterClassAttendanceBoost;
