// server/models/SportsGradeOverride.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

/**
 * Audit table for manual grade overrides (e.g. U <-> S).
 *
 * This table is the source of truth for manual grade edits.
 * The attendance engine (generateSportsAttendance.js) checks active grade overrides
 * during the rebuild cycle and assigns the overridden grade.
 *
 * Rows are NEVER deleted — is_active is toggled to preserve full audit trail.
 */
const SportsGradeOverride = sequelize.define('sports_grade_overrides', {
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
    comment: 'Denormalized for easy log display',
  },
  sports_course: {
    type: DataTypes.STRING(120),
    allowNull: false,
  },
  term: {
    type: DataTypes.DECIMAL,
    allowNull: false,
  },
  original_grade: {
    type: DataTypes.STRING(5),
    allowNull: false,
    defaultValue: 'U',
    comment: 'Original computed grade: S or U',
  },
  new_grade: {
    type: DataTypes.STRING(5),
    allowNull: false,
    defaultValue: 'S',
    comment: 'Overridden grade: S or U',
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
    comment: 'Reason code: MEDICAL, FINGERPRINT, DEVICE_ERROR, LATE_ARRIVAL, OTHER',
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
  tableName: 'sports_grade_overrides',
  timestamps: true,
  underscored: true,
  indexes: [
    {
      name: 'ix_grade_override_stu_num',
      fields: ['stu_num'],
    },
    {
      name: 'ix_grade_override_active',
      fields: ['is_active'],
    },
    {
      name: 'ix_grade_override_stu_course_term',
      fields: ['stu_num', 'sports_course', 'term', 'is_active'],
    },
    {
      unique: true,
      name: 'uq_grade_override_stu_course_term',
      fields: ['stu_num', 'sports_course', 'term'],
    },
  ],
});

module.exports = SportsGradeOverride;
