const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const HolidayList = sequelize.define('HolidayList', {
  id: {
    type: DataTypes.INTEGER,
    autoIncrement: true,
    primaryKey: true,
  },
  holiday: {
    type: DataTypes.STRING(255),
    allowNull: false,
  },
  date: {
    type: DataTypes.DATEONLY,
    allowNull: false,
  },
  end_date: {
    type: DataTypes.DATEONLY,
    allowNull: false,
  },
  day: {
    type: DataTypes.STRING(50),
    allowNull: true,
  },
}, {
  schema: 'app',
  tableName: 'holiday_list',
  timestamps: true,
  underscored: true,
});

module.exports = HolidayList;
