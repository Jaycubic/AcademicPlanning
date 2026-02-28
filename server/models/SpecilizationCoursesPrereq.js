// server/models/SpecilizationCoursesPrereq.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const SpecilizationCoursesPrereq = sequelize.define('SpecilizationCoursesPrereq', {
    id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    batch: {
        type: DataTypes.STRING,
        allowNull: true
    },
    semester: {
        type: DataTypes.STRING,
        allowNull: true
    },
    course_code: {
        type: DataTypes.STRING,
        allowNull: true
    },
    course_name: {
        type: DataTypes.STRING,
        allowNull: true
    },
    credits: {
        type: DataTypes.STRING,
        allowNull: true
    },
    major: {
        type: DataTypes.STRING,
        allowNull: true
    },
    minor: {
        type: DataTypes.STRING,
        allowNull: true
    },
    pre_req_course_code: {
        type: DataTypes.STRING,
        allowNull: true
    },
    area: {
        type: DataTypes.STRING,
        allowNull: true
    }
}, {
    tableName: 'specialization_courses_prereq',
    schema: 'app',
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: 'updated_at'
});

module.exports = SpecilizationCoursesPrereq;
