const { DataTypes } = require('sequelize');
const sequelize = require('../../config/connection');

const PgExperientialLearningCache = sequelize.define('pg_experiential_learning_cache', {
    id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true,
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
    semester: {
        type: DataTypes.TEXT,
        allowNull: false
    },
    mandatory_courses: {
        type: DataTypes.ARRAY(DataTypes.TEXT),
        defaultValue: []
    },
    updated_at: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: DataTypes.NOW
    }
}, {
    schema: 'app',
    tableName: 'pg_experiential_learning_cache',
    timestamps: false,
    indexes: [
        { name: 'idx_pg_expr_learn_cache_unique', unique: true, fields: ['batch', 'academic_year', 'semester'] }
    ]
});

module.exports = PgExperientialLearningCache;
