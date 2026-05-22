// server/models/FourthYearStudentData.js
// Bound to PostgreSQL (connection.js / schema: app), NOT MySQL
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const FourthYearStudentData = sequelize.define(
  'FourthYearStudentData',
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    // The canonical student identifier — same as StudentCvueNo in StudentData (MySQL)
    StudentCvueNo: {
      type: DataTypes.INTEGER,
      field: 'student_cvue_no',
      allowNull: false,
      unique: true,
    },
    StudentName: {
      type: DataTypes.STRING,
      field: 'student_name',
      allowNull: true,
    },
    Photo: {
      type: DataTypes.STRING,
      field: 'photo',
      allowNull: true,
    },
    // Validity comes exclusively from the Google Sheet — NEVER copied from StudentData
    Validity: {
      type: DataTypes.DATEONLY,
      field: 'validity',
      allowNull: true,
    },
    BloodGroup: {
      type: DataTypes.STRING,
      field: 'blood_group',
      allowNull: true,
    },
    Gender: {
      type: DataTypes.STRING,
      field: 'gender',
      allowNull: true,
    },
    Batch: {
      type: DataTypes.STRING,
      field: 'batch',
      allowNull: true,
    },
    DOB: {
      type: DataTypes.DATEONLY,
      field: 'dob',
      allowNull: true,
    },
    EmailID: {
      type: DataTypes.STRING,
      field: 'email_id',
      allowNull: true,
    },
    ContactNo: {
      type: DataTypes.STRING,
      field: 'contact_no',
      allowNull: true,
    },
  },
  {
    tableName: 'fourth_year_student_data',
    schema: 'app',
    timestamps: false,
  }
);

module.exports = FourthYearStudentData;
