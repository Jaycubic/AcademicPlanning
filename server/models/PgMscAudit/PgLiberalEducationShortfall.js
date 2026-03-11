// server/models/PgMscAudit/PgLiberalEducationShortfall.js
const { DataTypes } = require('sequelize');
const sequelize = require('../../config/connection');

const PgLiberalEducationShortfall = sequelize.define('pg_liberal_education_shortfalls', {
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
    missing_courses: {
        type: DataTypes.ARRAY(DataTypes.TEXT),
        defaultValue: []
    },
    failed_courses: {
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
    tableName: 'pg_liberal_education_shortfalls',
    timestamps: false, // Managed by audit_date manually
    indexes: [
        { name: 'idx_pg_lib_ed_sf_unique', unique: true, fields: ['student_id', 'batch', 'academic_year', 'period'] },
        { name: 'idx_pg_lib_ed_sf_batch', fields: ['batch'] },
        { name: 'idx_pg_lib_ed_sf_sid', fields: ['student_id'] }
    ]
});

module.exports = PgLiberalEducationShortfall;
