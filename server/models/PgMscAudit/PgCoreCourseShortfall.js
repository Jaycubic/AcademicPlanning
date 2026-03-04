// server/models/PgMscAudit/PgCoreCourseShortfall.js
const { DataTypes } = require('sequelize');
const sequelize = require('../../config/connection');

const PgCoreCourseShortfall = sequelize.define('pg_core_course_shortfall', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
    allowNull: false,
  },
  student_id: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  student_name: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  batch: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  academic_year: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  period: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  major: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  minor: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  missing_courses: {
    type: DataTypes.ARRAY(DataTypes.TEXT),
    allowNull: true,
    defaultValue: [],
  },
  failed_courses: {
    type: DataTypes.ARRAY(DataTypes.TEXT),
    allowNull: true,
    defaultValue: [],
  },
  audit_date: {
    type: DataTypes.DATE,
    allowNull: false,
    defaultValue: DataTypes.NOW,
  },
}, {
  schema: 'app',
  tableName: 'pg_core_course_shortfall',
  timestamps: false,
  indexes: [
    { fields: ['student_id'], name: 'idx_pg_core_student_id' },
    { fields: ['batch'], name: 'idx_pg_core_batch' },
    { 
      unique: true, 
      fields: ['student_id', 'batch', 'academic_year', 'period'],
      name: 'idx_pg_core_unique'
    },
  ],
});

module.exports = PgCoreCourseShortfall;
