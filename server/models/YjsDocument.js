// server/models/YjsDocument.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const YjsDocument = sequelize.define('yjs_document', {
  name: {
    type: DataTypes.STRING,
    primaryKey: true,
    allowNull: false,
    unique: true,
  },
  update: {
    type: DataTypes.BLOB('long'),
    allowNull: false,
  },
}, {
  schema: 'app',
  tableName: 'yjs_documents',
  timestamps: true,
  underscored: true,
});

module.exports = YjsDocument;
