// server/models/SpecializationMinorShortfall.js
// Updated model with custom index name to avoid length limit issues

const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const SpecializationMinorShortfall = sequelize.define('specialization_minor_shortfall', {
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
  semester: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  minor: {
    type: DataTypes.TEXT,
    allowNull: false,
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
  tableName: 'specialization_minor_shortfall',
  timestamps: false,
  indexes: [
    { fields: ['student_id'], name: 'idx_spec_minor_student_id' },
    { fields: ['batch'], name: 'idx_spec_minor_batch' },
    { fields: ['academic_year'], name: 'idx_spec_minor_academic_year' },
    { fields: ['semester'], name: 'idx_spec_minor_semester' },
    { 
      unique: true, 
      fields: ['student_id', 'batch', 'academic_year', 'semester'],
      name: 'idx_spec_minor_unique'  // Short custom name to avoid truncation
    },
  ],
});

module.exports = SpecializationMinorShortfall;