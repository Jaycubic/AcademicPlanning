// server/models/PgMscAudit/PgValueAddedCache.js
const { DataTypes } = require('sequelize');
const sequelize = require('../../config/connection');

const PgValueAddedCache = sequelize.define('pg_value_added_course_cache', {
    id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    batch: {
        type: DataTypes.TEXT,
        allowNull: false
    },
    academic_year: {
        type: DataTypes.TEXT,
        allowNull: false
    },
    semester: {
        type: DataTypes.TEXT,
        allowNull: false
    },
    mandatory_courses: {
        type: DataTypes.ARRAY(DataTypes.TEXT),
        allowNull: false,
        defaultValue: []
    }
}, {
    schema: 'app',
    tableName: 'pg_value_added_course_cache',
    timestamps: true,
    underscored: true
});

module.exports = PgValueAddedCache;
