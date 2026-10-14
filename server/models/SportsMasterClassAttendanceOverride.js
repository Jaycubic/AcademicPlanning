// server/models/SportsMasterClassAttendanceOverride.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

/**
 * MasterClass Attendance Manual Overrides & Audit Log
 *
 * Audit trail and state for manually marked attendance boosts (+10%)
 * when a student attended a MasterClass event but biometric punch failed.
 *
 * If is_active is true, the student receives the event attendance boost (+10%)
 * in sports attendance calculations regardless of biometric punch log status.
 */
const SportsMasterClassAttendanceOverride = sequelize.define('sports_masterclass_attendance_overrides', {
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
  event_name: {
    type: DataTypes.STRING(150),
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
  boost_percentage: {
    type: DataTypes.DECIMAL(5, 2),
    allowNull: false,
    defaultValue: 10.00,
  },
  original_attended: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false,
  },
  new_attended: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: true,
  },
  is_active: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: true,
  },
  override_reason: {
    type: DataTypes.STRING(50),
    allowNull: false,
  },
  remarks: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  overridden_by_user_id: {
    type: DataTypes.INTEGER,
    allowNull: false,
  },
  overridden_by_username: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  overridden_by_role: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  reverted_by_user_id: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  reverted_by_username: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  reverted_at: {
    type: DataTypes.DATE,
    allowNull: true,
  },
  created_at: {
    type: DataTypes.DATE,
    allowNull: true,
    field: 'created_at',
  },
  updated_at: {
    type: DataTypes.DATE,
    allowNull: true,
    field: 'updated_at',
  },
}, {
  schema: 'app',
  tableName: 'sports_masterclass_attendance_overrides',
  timestamps: true,
  underscored: true,
  indexes: [
    { name: 'ix_mc_override_stu_num', fields: ['stu_num'] },
    { name: 'ix_mc_override_active', fields: ['is_active'] },
    { name: 'ix_mc_override_event_uid', fields: ['event_uid'] },
    { name: 'uq_mc_override_registration', unique: true, fields: ['registration_id'] },
  ],
});

module.exports = SportsMasterClassAttendanceOverride;
