// server/models/MinorCreditsShortfall.js
// Stores students who have not met the Minor earned-credit requirement
// for their graduating year (Year 4 / Year 3 exit).
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const MinorCreditsShortfall = sequelize.define('minor_credits_shortfall', {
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
  major: {
    type: DataTypes.TEXT,
    allowNull: false,
    defaultValue: '',
  },
  minor: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  // Total minor earned credits (mnco + mnel, de-duped, manual_override=false)
  minor_earned_credits: {
    type: DataTypes.DECIMAL(6, 2),
    allowNull: false,
    defaultValue: 0,
  },
  // Total of major + minor earned credits for this student
  total_earned_credits: {
    type: DataTypes.DECIMAL(6, 2),
    allowNull: false,
    defaultValue: 0,
  },
  audit_date: {
    type: DataTypes.DATE,
    allowNull: false,
    defaultValue: DataTypes.NOW,
  },
}, {
  schema: 'app',
  tableName: 'minor_credits_shortfall',
  timestamps: false,
  indexes: [
    { fields: ['student_id'],   name: 'idx_mncr_student_id' },
    { fields: ['batch'],        name: 'idx_mncr_batch' },
    { fields: ['academic_year'],name: 'idx_mncr_academic_year' },
    { fields: ['semester'],     name: 'idx_mncr_semester' },
    {
      unique: true,
      fields: ['student_id', 'batch', 'academic_year', 'semester'],
      name:   'idx_mncr_unique',
    },
  ],
});

module.exports = MinorCreditsShortfall;
