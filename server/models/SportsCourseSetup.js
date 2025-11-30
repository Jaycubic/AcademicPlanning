// server/models/SportsCourseSetup.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const SportsCourseSetup = sequelize.define('sports_course_setup', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
    allowNull: false,
  },
  sports_course: {
    type: DataTypes.STRING(200),
    allowNull: false,
  },
  day: {
    type: DataTypes.STRING(20),
    allowNull: false,
  },
  date: {
    type: DataTypes.DATEONLY,
    allowNull: false,
  },
  time_slot: {
    type: DataTypes.STRING(50),
    allowNull: false,
  },
  start_time: {
    type: DataTypes.TIME,
    allowNull: false,
  },
  end_time: {
    type: DataTypes.TIME,
    allowNull: false,
  },
  term: {
    type: DataTypes.DECIMAL,
    allowNull: false,
  },
}, {
  schema: 'app',
  tableName: 'sports_course_setup',
  timestamps: true,
  underscored: true,
  indexes: [
    { name: 'idx_sports_course_setup_day_trgm', fields: ['day'], parser: 'gin_trgm_ops' }, // Note: Requires pg_trgm extension; Sequelize may need custom index definition
    { name: 'idx_sports_course_setup_sports_course_gin', fields: ['sports_course'], parser: 'gin_trgm_ops' }, // Note: Requires pg_trgm extension; Sequelize may need custom index definition
    { name: 'sports_course_setup_date', fields: ['date'] },
    { name: 'sports_course_setup_day', fields: ['day'] },
    { name: 'sports_course_setup_end_time', fields: ['end_time'] },
    { name: 'sports_course_setup_sports_course', fields: ['sports_course'] },
    { name: 'sports_course_setup_start_time', fields: ['start_time'] },
    { name: 'sports_course_setup_term', fields: ['term'] },
    { name: 'sports_course_setup_time_slot', fields: ['time_slot'] },
    {
      unique: true,
      fields: ['sports_course', 'date'],
    },
  ],
});

module.exports = SportsCourseSetup;