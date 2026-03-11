// server/models/PgMscAudit/PgSpecializationMinorShortfall.js
const { DataTypes } = require('sequelize');
const sequelize = require('../../config/connection');

const PgSpecializationMinorShortfall = sequelize.define('pg_spec_minor_shortfalls', {
    id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true,
        allowNull: false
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
    minor: {
        type: DataTypes.TEXT
    },
    missing_courses: {
        type: DataTypes.ARRAY(DataTypes.TEXT),
        defaultValue: []
    },
    failed_courses: {
        type: DataTypes.ARRAY(DataTypes.TEXT),
        defaultValue: []
    },
    negative_courses: {
        type: DataTypes.ARRAY(DataTypes.TEXT),
        defaultValue: []
    },
    prereq_violations: {
        type: DataTypes.ARRAY(DataTypes.TEXT),
        defaultValue: []
    },
    audit_date: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: DataTypes.NOW
    }
}, {
    schema: 'app',
    tableName: 'pg_spec_minor_shortfalls',
    timestamps: false,
    indexes: [
        { name: 'idx_pg_spec_minor_sf_unique', unique: true, fields: ['student_id', 'batch', 'academic_year', 'period'] },
        { name: 'idx_pg_spec_minor_sf_batch', fields: ['batch'] }
    ]
});

module.exports = PgSpecializationMinorShortfall;
