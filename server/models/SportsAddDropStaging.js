// server/models/SportsAddDropStaging.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const SportsAddDropStaging = sequelize.define('sports_add_drop_staging', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
    allowNull: false,
  },
  stu_num: {
    type: DataTypes.CHAR(10),
    allowNull: false,
  },
  enrollment_status: {
    type: DataTypes.STRING(50),
    allowNull: true,
  },
  last_modified_date: {
    type: DataTypes.STRING(50),
    allowNull: true,
  },
  sports_course: {
    type: DataTypes.STRING(120),
    allowNull: true,
  },
  term: {
    type: DataTypes.DECIMAL,
    allowNull: true,
  },
}, {
  schema: 'app',
  tableName: 'sports_add_drop_staging',
  timestamps: true,
  underscored: true,
  indexes: [
    { name: 'ix_sports_staging_stu_num', fields: ['stu_num'] },
  ],
});

module.exports = SportsAddDropStaging;
