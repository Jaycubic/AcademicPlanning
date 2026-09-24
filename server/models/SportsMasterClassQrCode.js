// server/models/SportsMasterClassQrCode.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

/**
 * MasterClass UPI QR Code model
 * 
 * Maximum 3 QR codes may exist simultaneously (enforced by DB trigger
 * trg_masterclass_qr_max_three and API validation).
 * QR codes are randomly rotated per registration to distribute payment load.
 */
const SportsMasterClassQrCode = sequelize.define('sports_masterclass_qr_codes', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
    allowNull: false,
  },
  label: {
    type: DataTypes.STRING(100),
    allowNull: false,
  },
  account_holder_name: {
    type: DataTypes.STRING(100),
    allowNull: false,
  },
  upi_vpa: {
    type: DataTypes.STRING(100),
    allowNull: false,
  },
  image_path: {
    type: DataTypes.STRING(255),
    allowNull: false,
  },
  is_active: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: true,
  },
  uploaded_by_user_id: {
    type: DataTypes.INTEGER,
    allowNull: false,
  },
  uploaded_by_username: {
    type: DataTypes.STRING(100),
    allowNull: false,
  },
}, {
  schema: 'app',
  tableName: 'sports_masterclass_qr_codes',
  timestamps: true,
  underscored: true,
  indexes: [
    { name: 'ix_masterclass_qr_is_active', fields: ['is_active'] },
  ],
});

module.exports = SportsMasterClassQrCode;
