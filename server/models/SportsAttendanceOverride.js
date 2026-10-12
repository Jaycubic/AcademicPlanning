// server/models/SportsAttendanceOverride.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

/**
 * Audit table for manual attendance overrides (Absent → Present).
 *
 * This table is the source of truth for all manual edits.
 * The attendance engine (generateSportsAttendance.js) checks active overrides
 * and surgically skips those rows during its destroy/bulkCreate cycle.
 *
 * Rows are NEVER deleted — is_active is toggled to preserve full audit trail.
 */
const SportsAttendanceOverride = sequelize.define('sports_attendance_overrides', {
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
  sports_course: {
    type: DataTypes.STRING(120),
    allowNull: false,
  },
  term: {
    type: DataTypes.DECIMAL,
    allowNull: false,
  },
  punchdate: {
    type: DataTypes.STRING(10),
    allowNull: false,
    comment: 'DD-MM-YYYY format, matches sports_attendance.punchdate',
  },
  original_attendance: {
    type: DataTypes.CHAR(1),
    allowNull: false,
    defaultValue: 'A',
    comment: 'Always A — only absent records can be overridden',
  },
  new_attendance: {
    type: DataTypes.CHAR(1),
    allowNull: false,
    defaultValue: 'P',
    comment: 'Always P — overrides flip absent to present',
  },
  is_active: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: true,
    comment: 'true = override in effect, false = reverted',
  },
  override_reason: {
    type: DataTypes.STRING(50),
    allowNull: false,
    comment: 'Hardcoded reason code: MEDICAL, FINGERPRINT, DEVICE_ERROR, LATE_ARRIVAL, OTHER',
  },
  custom_reason: {
    type: DataTypes.TEXT,
    allowNull: true,
    comment: 'Manual user input explanation / remarks',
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
  student_name: {
    type: DataTypes.STRING(80),
    allowNull: false,
    comment: 'Denormalized for easy log display',
  },
  coach_name: {
    type: DataTypes.STRING(60),
    allowNull: true,
    comment: 'Denormalized for easy log display',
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
  tableName: 'sports_attendance_overrides',
  timestamps: true,
  underscored: true,
  indexes: [
    {
      name: 'ix_override_stu_num',
      fields: ['stu_num'],
    },
    {
      name: 'ix_override_active',
      fields: ['is_active'],
    },
    {
      name: 'ix_override_stu_active',
      fields: ['stu_num', 'is_active'],
    },
    {
      unique: true,
      name: 'uq_override_stu_course_term_date',
      fields: ['stu_num', 'sports_course', 'term', 'punchdate'],
    },
  ],
});

module.exports = SportsAttendanceOverride;
