// server/models/Faculty.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const Faculty = sequelize.define('faculty', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
    allowNull: false,
  },
  employee_id: {
    type: DataTypes.TEXT,
    allowNull: true,  // Updated to allow NULL
    unique: true,
  },
  name: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  designation: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  school_id: {
    type: DataTypes.INTEGER,
    allowNull: true,
    references: {
      model: 'school',
      key: 'id',
    },
  },
  reporting_manager: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  department_id: {
    type: DataTypes.INTEGER,
    allowNull: true,
    references: {
      model: 'department',
      key: 'id',
    },
  },
  area_id: {
    type: DataTypes.INTEGER,
    allowNull: true,
    references: {
      model: 'area',
      key: 'id',
    },
  },
  active: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  // New columns (all allowNull: true by default)
  sfdcid: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  email: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  mobile: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  regular_visiting: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  pan_card_number: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  pan_card_attachment: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  aadhar_card_number: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  aadhar_card_attachment: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  gst_number: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  company_name: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  self_photo: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  address: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  cancel_cheque_copy: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  workload: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  // New upload documents
  rctc_attachment: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  driving_license_number: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  driving_license_attachment: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  // Draft support
  profile_draft_status: {
    type: DataTypes.TEXT,   // 'draft' | 'submitted' | null
    allowNull: true,
  },
  // Bank Details
  account_holder_name: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  bank_name: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  account_type: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  account_number: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  ifsc_code: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  branch_name_address: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  // GST Details
  gst_applicable: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  name_as_per_gst: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  // Vehicle Details
  own_vehicle: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
}, {
  schema: 'app',
  tableName: 'faculty',
  timestamps: false,
  indexes: [
    { fields: ['employee_id'] },
    { fields: ['school_id'] },
    { fields: ['department_id'] },
    { fields: ['area_id'] },
  ],
});

module.exports = Faculty;