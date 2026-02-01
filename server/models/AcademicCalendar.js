const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const AcademicCalendar = sequelize.define('AcademicCalendar', {
  id: {
    type: DataTypes.INTEGER,
    autoIncrement: true,
    primaryKey: true,
  },
  event_name: {
    type: DataTypes.STRING(255),
    allowNull: false,
  },
  start_date: {
    type: DataTypes.DATEONLY,
    allowNull: false,
  },
  end_date: {
    type: DataTypes.DATEONLY,
    allowNull: true,
  },
  start_day: {
    type: DataTypes.STRING(20),
    allowNull: true,
  },
  end_day: {
    type: DataTypes.STRING(20),
    allowNull: true,
  },
}, {
  schema: 'app',
  tableName: 'academic_calendar',
  timestamps: true,
  underscored: true,
});

module.exports = AcademicCalendar;
