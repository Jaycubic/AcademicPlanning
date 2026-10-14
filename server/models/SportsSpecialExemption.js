// server/models/SportsSpecialExemption.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

/**
 * Audit and persistent state table for Sports Director (SportsSuperAdmin) Special Exemptions.
 *
 * Allows adding percentage (e.g. +30%) to attendance for students (typically U grade <75%),
 * with an open comment/justification.
 * When applied, the rule flows and the grade updates by default (e.g. U -> S if total >= 75%).
 *
 * This table is independent from biometric attendance and grade overrides.
 * It is integrated during attendance build/rebuild, summary reporting, and consolidated exports.
 */
const SportsSpecialExemption = sequelize.define('sports_special_exemptions', {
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
    comment: 'Denormalized for quick display',
  },
  sports_course: {
    type: DataTypes.STRING(120),
    allowNull: false,
  },
  term: {
    type: DataTypes.DECIMAL,
    allowNull: false,
  },
  coach_name: {
    type: DataTypes.STRING(60),
    allowNull: true,
  },
  original_percentage: {
    type: DataTypes.DECIMAL(5, 2),
    allowNull: false,
    defaultValue: 0.0,
    comment: 'Attendance % before exemption (e.g. 70.00)',
  },
  exemption_percentage: {
    type: DataTypes.DECIMAL(5, 2),
    allowNull: false,
    defaultValue: 0.0,
    comment: 'Percentage added by Sports Director (e.g. 30.00)',
  },
  final_percentage: {
    type: DataTypes.DECIMAL(5, 2),
    allowNull: false,
    defaultValue: 0.0,
    comment: 'Effective attendance % after exemption (capped at 100.00)',
  },
  original_grade: {
    type: DataTypes.STRING(5),
    allowNull: false,
    defaultValue: 'U',
    comment: 'Grade before exemption',
  },
  new_grade: {
    type: DataTypes.STRING(5),
    allowNull: false,
    defaultValue: 'S',
    comment: 'Grade after exemption (S if final_percentage >= 75, else U)',
  },
  comment: {
    type: DataTypes.TEXT,
    allowNull: false,
    comment: 'Sports Director / SportsSuperAdmin Open Comment / Justification',
  },
  is_active: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: true,
    comment: 'true = active exemption, false = reverted',
  },
  exempted_by_user_id: {
    type: DataTypes.INTEGER,
    allowNull: false,
  },
  exempted_by_username: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  exempted_by_role: {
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
  tableName: 'sports_special_exemptions',
  schema: 'app',
  timestamps: true,
  createdAt: 'created_at',
  updatedAt: 'updated_at',
  indexes: [
    {
      unique: true,
      fields: ['stu_num', 'sports_course', 'term'],
      name: 'uq_special_exemption_stu_course_term',
    },
    {
      fields: ['stu_num'],
      name: 'ix_special_exemption_stu_num',
    },
    {
      fields: ['is_active'],
      name: 'ix_special_exemption_active',
    },
  ],
});

module.exports = SportsSpecialExemption;
