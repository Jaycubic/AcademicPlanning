// server/models/PgMscAudit/PgValueAddedShortfall.js
const { DataTypes } = require('sequelize');
const sequelize = require('../../config/connection');

const PgValueAddedShortfall = sequelize.define('pg_value_added_shortfall', {
    id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    student_id: {
        type: DataTypes.TEXT,
        allowNull: false
    },
    student_name: {
        type: DataTypes.TEXT,
        allowNull: false
    },
    batch: {
        type: DataTypes.TEXT,
        allowNull: false
    },
    academic_year: {
        type: DataTypes.TEXT,
        allowNull: false
    },
    period: {
        type: DataTypes.TEXT,
        allowNull: false
    },
    missing_courses: {
        type: DataTypes.JSONB,
        defaultValue: []
    },
    failed_courses: {
        type: DataTypes.JSONB,
        defaultValue: []
    },
    audit_date: {
        type: DataTypes.DATE,
        defaultValue: DataTypes.NOW
    }
}, {
    schema: 'app',
    tableName: 'pg_value_added_shortfall',
    timestamps: true,
    underscored: true
});

module.exports = PgValueAddedShortfall;
