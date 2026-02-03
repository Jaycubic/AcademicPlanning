// server/models/UokFinePerformingArts.js
// Model for uok_fine_performing_arts table (repeat similar for others, but I'll show one; duplicate for the rest)

const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const UokHumanities = sequelize.define('uok_humanities', {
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
  uok_name: {
    type: DataTypes.TEXT,
    allowNull: false,
    defaultValue: 'UoK - Humanities',
  },
  count_met: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0,
  },
  shortfall_detail: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  audit_date: {
    type: DataTypes.DATE,
    allowNull: false,
    defaultValue: DataTypes.NOW,
  },
}, {
  schema: 'app',
  tableName: 'uok_humanities',
  timestamps: false,  // Use audit_date instead
  indexes: [
    { fields: ['student_id'] },
    { fields: ['batch'] },
    { fields: ['academic_year'] },
    { unique: true, fields: ['student_id', 'batch', 'academic_year'] },
  ],
});

module.exports = UokHumanities;

// Similarly, create UokHumanities.js, UokPhysicalNaturalSciences.js, UokGlobalStudies.js, UokSocialSciences.js
// by duplicating the above, changing tableName, uok_name default, and index names accordingly.
// For brevity, assume they are created identically with variations.