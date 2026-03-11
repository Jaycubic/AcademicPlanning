const { DataTypes } = require('sequelize');
const sequelize = require('../../config/connection');

const PgExperientialLearningShortfall = sequelize.define('pg_experiential_learning_shortfalls', {
    id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true,
    },
    student_id: {
        type: DataTypes.STRING(50),
        allowNull: false,
    },
    student_name: {
        type: DataTypes.STRING(255),
        allowNull: true,
    },
    batch: {
        type: DataTypes.STRING(100),
        allowNull: false,
    },
    academic_year: {
        type: DataTypes.STRING(100),
        allowNull: false,
    },
    period: {
        type: DataTypes.STRING(50),
        allowNull: false,
    },
    missing_courses: {
        type: DataTypes.JSONB,
        defaultValue: [],
    },
    failed_courses: {
        type: DataTypes.JSONB,
        defaultValue: [],
    },
    audit_date: {
        type: DataTypes.DATE,
        defaultValue: DataTypes.NOW,
    },
}, {
    tableName: 'pg_experiential_learning_shortfalls',
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: 'updated_at',
});

module.exports = PgExperientialLearningShortfall;
