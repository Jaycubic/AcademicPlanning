// server/models/SportsMasterClassEvent.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

/**
 * MasterClass Event model
 * 
 * Note: event_uid is generated exclusively by Postgres trigger trg_masterclass_event_uid
 * using sequence app.sports_masterclass_event_uid_seq (e.g. MCE-T2-00001).
 * Never set event_uid yourself on create.
 */
const SportsMasterClassEvent = sequelize.define('sports_masterclass_events', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
    allowNull: false,
  },
  event_uid: {
    type: DataTypes.STRING(20),
    allowNull: true,
    unique: true,
  },
  event_name: {
    type: DataTypes.STRING(150),
    allowNull: false,
  },
  term: {
    type: DataTypes.DECIMAL,
    allowNull: false,
  },
  event_date: {
    type: DataTypes.DATEONLY,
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
  venue: {
    type: DataTypes.STRING(150),
    allowNull: true,
  },
  boost_percentage: {
    type: DataTypes.DECIMAL(5, 2),
    allowNull: false,
    defaultValue: 10.00,
  },
  status: {
    type: DataTypes.STRING(20),
    allowNull: false,
    defaultValue: 'ACTIVE',
  },
  notes: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  created_by_user_id: {
    type: DataTypes.INTEGER,
    allowNull: false,
  },
  created_by_username: {
    type: DataTypes.STRING(100),
    allowNull: false,
  },
}, {
  schema: 'app',
  tableName: 'sports_masterclass_events',
  timestamps: true,
  underscored: true,
  indexes: [
    { name: 'ix_masterclass_events_term', fields: ['term'] },
    { name: 'ix_masterclass_events_date', fields: ['event_date'] },
    { name: 'ix_masterclass_events_status', fields: ['status'] },
  ],
});

module.exports = SportsMasterClassEvent;
