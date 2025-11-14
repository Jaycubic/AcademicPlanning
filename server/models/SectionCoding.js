// server/models/SectionCoding.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const SectionCoding = sequelize.define('section_coding', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
    allowNull: false,
  },
  code: {
    type: DataTypes.TEXT,
    allowNull: false,
    unique: true,
  },
  section_alphabet: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
}, {
  schema: 'app',
  tableName: 'section_coding',
  timestamps: false,
  indexes: [
    { fields: ['code'] },
  ],
});

module.exports = SectionCoding;