// server/models/NegativePrerequisite.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const NegativePrerequisite = sequelize.define('negative_prerequisite', {
    id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true,
        allowNull: false,
    },
    batch: {
        type: DataTypes.TEXT,
        allowNull: false,
    },
    major: {
        type: DataTypes.TEXT,
        allowNull: true,
    },
    minor: {
        type: DataTypes.TEXT,
        allowNull: true,
    },
    course_code: {
        type: DataTypes.TEXT,
        allowNull: true,
    },
    negative_prerequisites: {
        type: DataTypes.TEXT,
        allowNull: true,
    },
}, {
    schema: 'app',
    tableName: 'negative_prerequisites',
    timestamps: true,
    underscored: true,
    indexes: [
        { fields: ['batch'] },
        { fields: ['course_code'] },
    ],
});

module.exports = NegativePrerequisite;
