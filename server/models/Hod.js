// server/models/Hod.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const Hod = sequelize.define('hod', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
    allowNull: false,
  },
  name: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  email: {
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
  active: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
}, {
  schema: 'app',
  tableName: 'hod',
  timestamps: false,
  indexes: [
    { fields: ['department_id'] },
  ],
});

module.exports = Hod;