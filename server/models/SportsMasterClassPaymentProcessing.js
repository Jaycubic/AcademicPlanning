// server/models/SportsMasterClassPaymentProcessing.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

/**
 * Tracks the two asynchronous pipelines (OCR extraction & Google Drive backup)
 * and the synchronous quality gate results for a MasterClass payment screenshot.
 */
const SportsMasterClassPaymentProcessing = sequelize.define('sports_masterclass_payment_processing', {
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
    references: {
      model: 'sports_masterclass_registrations',
      key: 'id',
    },
  },
  screenshot_path: {
    type: DataTypes.STRING(255),
    allowNull: false,
  },
  screenshot_original_filename: {
    type: DataTypes.STRING(255),
    allowNull: true,
  },
  image_width: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  image_height: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  file_size_bytes: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  brightness_score: {
    type: DataTypes.DECIMAL(6, 2),
    allowNull: true,
  },
  contrast_score: {
    type: DataTypes.DECIMAL(6, 2),
    allowNull: true,
  },
  sharpness_score: {
    type: DataTypes.DECIMAL(10, 2),
    allowNull: true,
  },
  quality_passed: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: true,
  },
  quality_checked_at: {
    type: DataTypes.DATE,
    allowNull: true,
  },
  ocr_status: {
    type: DataTypes.STRING(20),
    allowNull: false,
    defaultValue: 'PENDING',
    validate: {
      isIn: [['PENDING', 'PROCESSING', 'COMPLETED', 'FAILED', 'DUPLICATE_FLAGGED']],
    },
  },
  ocr_attempts: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0,
  },
  ocr_last_error: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  extracted_utr: {
    type: DataTypes.STRING(12),
    allowNull: true,
  },
  ocr_confidence: {
    type: DataTypes.STRING(10),
    allowNull: true,
  },
  ocr_raw_text: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  ocr_matched_label: {
    type: DataTypes.STRING(50),
    allowNull: true,
  },
  ocr_completed_at: {
    type: DataTypes.DATE,
    allowNull: true,
  },
  drive_upload_status: {
    type: DataTypes.STRING(20),
    allowNull: false,
    defaultValue: 'PENDING',
    validate: {
      isIn: [['PENDING', 'PROCESSING', 'COMPLETED', 'FAILED']],
    },
  },
  drive_attempts: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0,
  },
  drive_last_error: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  google_drive_file_id: {
    type: DataTypes.STRING(100),
    allowNull: true,
  },
  google_drive_file_url: {
    type: DataTypes.STRING(255),
    allowNull: true,
  },
  drive_uploaded_at: {
    type: DataTypes.DATE,
    allowNull: true,
  },
  ocr_extracted_date: {
    type: DataTypes.DATEONLY,
    allowNull: true,
  },
  date_verification_status: {
    type: DataTypes.STRING(30),
    allowNull: true,
    defaultValue: 'PENDING',
  },
  date_difference_hours: {
    type: DataTypes.DECIMAL(6, 2),
    allowNull: true,
  },
}, {
  schema: 'app',
  tableName: 'sports_masterclass_payment_processing',
  timestamps: true,
  underscored: true,
  indexes: [
    { name: 'ix_masterclass_payproc_registration_id', fields: ['registration_id'] },
    { name: 'ix_masterclass_payproc_ocr_status', fields: ['ocr_status'] },
    { name: 'ix_masterclass_payproc_drive_status', fields: ['drive_upload_status'] },
    { name: 'uq_masterclass_payproc_registration', unique: true, fields: ['registration_id'] },
  ],
});

module.exports = SportsMasterClassPaymentProcessing;
