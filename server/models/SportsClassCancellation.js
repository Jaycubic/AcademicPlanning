// server/models/SportsClassCancellation.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const SportsClassCancellation = sequelize.define('sports_class_cancellations', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
    allowNull: false,
  },
  cancellation_scope: {
    type: DataTypes.STRING(20),
    allowNull: false,
    validate: {
      isIn: [['ALL', 'INDIVIDUAL']],
    },
  },
  sports_course: {
    type: DataTypes.STRING(200),
    allowNull: false,
  },
  term: {
    type: DataTypes.DECIMAL,
    allowNull: false,
  },
  cancellation_date: {
    type: DataTypes.DATEONLY,
    allowNull: false,
  },
  punchdate: {
    type: DataTypes.STRING(10),
    allowNull: false,
  },
  time_slot: {
    type: DataTypes.STRING(50),
    allowNull: true,
  },
  start_time: {
    type: DataTypes.TIME,
    allowNull: true,
  },
  end_time: {
    type: DataTypes.TIME,
    allowNull: true,
  },
  stu_num: {
    type: DataTypes.CHAR(10),
    allowNull: true,
  },
  student_name: {
    type: DataTypes.STRING(80),
    allowNull: true,
  },
  coach_name: {
    type: DataTypes.STRING(60),
    allowNull: true,
  },
  reason_category: {
    type: DataTypes.STRING(50),
    allowNull: false,
  },
  reason_details: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  is_active: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: true,
  },
  cancelled_by_user_id: {
    type: DataTypes.INTEGER,
    allowNull: false,
  },
  cancelled_by_username: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  cancelled_by_role: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  reverted_by_user_id: {
    type: DataTypes.INTEGER,
    allowNull: true,
  },
  reverted_by_username: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  reverted_at: {
    type: DataTypes.DATE,
    allowNull: true,
  },
}, {
  schema: 'app',
  tableName: 'sports_class_cancellations',
  timestamps: true,
  underscored: true,
  indexes: [
    {
      name: 'ix_sports_cancellation_active',
      fields: ['is_active'],
    },
    {
      name: 'ix_sports_cancellation_course_term_date',
      fields: ['sports_course', 'term', 'cancellation_date'],
    },
    {
      name: 'ix_sports_cancellation_stu_num',
      fields: ['stu_num'],
    },
    {
      name: 'ix_sports_cancellation_punchdate',
      fields: ['punchdate'],
    },
  ],
});

module.exports = SportsClassCancellation;
