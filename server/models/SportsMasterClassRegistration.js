// server/models/SportsMasterClassRegistration.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

/**
 * MasterClass Registration model (SportsMasterClassStudentsDetails)
 * 
 * One row = one student's registration to one event.
 * transaction_id stores the standardized 12-digit UTR and is globally unique.
 * qr_code_id / qr_account_name capture which rotated QR code was shown.
 */
const SportsMasterClassRegistration = sequelize.define('sports_masterclass_registrations', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
    allowNull: false,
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
  batch: {
    type: DataTypes.STRING(50),
    allowNull: true,
  },
  sport_course_1: {
    type: DataTypes.STRING(120),
    allowNull: true,
  },
  sport_course_2: {
    type: DataTypes.STRING(120),
    allowNull: true,
  },
  sport_course_3: {
    type: DataTypes.STRING(120),
    allowNull: true,
  },
  boosted_sport_course: {
    type: DataTypes.STRING(120),
    allowNull: false,
  },
  pre_registration_attendance_pct: {
    type: DataTypes.DECIMAL(5, 2),
    allowNull: true,
  },
  transaction_id: {
    type: DataTypes.STRING(12),
    allowNull: true,
    unique: true,
    validate: {
      is12Digits(value) {
        if (value !== null && value !== undefined && value !== '') {
          if (!/^[0-9]{12}$/.test(value)) {
            throw new Error('UTR must be exactly 12 digits');
          }
        }
      },
    },
  },
  payment_screenshot_path: {
    type: DataTypes.STRING(255),
    allowNull: true,
  },
  qr_code_id: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  qr_account_name: {
    type: DataTypes.STRING(100),
    allowNull: true,
  },
  is_emergency_registration: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false,
  },
  fee_charged: {
    type: DataTypes.DECIMAL(6, 2),
    allowNull: true,
  },
  submitted_at: {
    type: DataTypes.DATE,
    allowNull: false,
    defaultValue: DataTypes.NOW,
  },
}, {
  schema: 'app',
  tableName: 'sports_masterclass_registrations',
  timestamps: true,
  underscored: true,
  indexes: [
    { name: 'ix_masterclass_reg_stu_num', fields: ['stu_num'] },
    { name: 'ix_masterclass_reg_event_uid', fields: ['event_uid'] },
    { name: 'ix_masterclass_reg_boosted_course', fields: ['boosted_sport_course'] },
    { name: 'ix_masterclass_reg_stu_boosted', fields: ['stu_num', 'boosted_sport_course'] },
    { name: 'ix_masterclass_reg_qr_code_id', fields: ['qr_code_id'] },
    {
      name: 'uq_masterclass_reg_student_event',
      unique: true,
      fields: ['stu_num', 'event_uid'],
    },
    {
      name: 'uq_masterclass_reg_transaction_id',
      unique: true,
      fields: ['transaction_id'],
    },
  ],
});

module.exports = SportsMasterClassRegistration;
