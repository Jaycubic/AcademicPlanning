// server/models/VisitingFacultyPayment.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const VisitingFacultyPayment = sequelize.define('visiting_faculty_payment', {
  sn: { type: DataTypes.INTEGER, primaryKey: true, allowNull: true, field: 'S.N.' },
  payment_date: { type: DataTypes.TEXT, allowNull: true, field: 'Payment Date' },
  faculty_name: { type: DataTypes.TEXT, allowNull: true, field: 'Faculty Name' },
  name_as_per_bank: { type: DataTypes.TEXT, allowNull: true, field: 'Name as per Bank record' },
  semester: { type: DataTypes.TEXT, allowNull: true, field: 'Semester' },
  course_code: { type: DataTypes.TEXT, allowNull: true, field: 'Course Code' },
  section: { type: DataTypes.TEXT, allowNull: true, field: 'Section' },
  course_offering_id: { type: DataTypes.TEXT, allowNull: true, field: 'Course Offering ID' },
  course_title: { type: DataTypes.TEXT, allowNull: true, field: 'Course Title' },
  ug_pg: { type: DataTypes.TEXT, allowNull: true, field: 'Undergraduate/Postgraduate' },
  area: { type: DataTypes.TEXT, allowNull: true, field: 'Area' },
  duration: { type: DataTypes.TEXT, allowNull: true, field: 'Duration' },
  course_level: { type: DataTypes.TEXT, allowNull: true, field: 'Course Level' },
  credits: { type: DataTypes.TEXT, allowNull: true, field: 'Credits' },
  sessions: { type: DataTypes.TEXT, allowNull: true, field: 'Sessions' },
  min_sessions: { type: DataTypes.TEXT, allowNull: true, field: 'Min Sessions' },
  honorarium_per_session: { type: DataTypes.TEXT, allowNull: true, field: 'Honorarium Per Session' },
  actual_sessions_conducted: { type: DataTypes.TEXT, allowNull: true, field: 'Number of Actual Sessions Conducted' },
  partial_payment_sessions: { type: DataTypes.TEXT, allowNull: true, field: 'No of Actual Sessions Conducted for partial Payment' },
  honorarium: { type: DataTypes.TEXT, allowNull: true, field: 'Honorarium' },
  gst_applicable: { type: DataTypes.TEXT, allowNull: true, field: 'GST Applicable' },
  gst_18: { type: DataTypes.TEXT, allowNull: true, field: 'GST 18%' },
  total_honorarium: { type: DataTypes.TEXT, allowNull: true, field: 'Total Honorarium' },
  actual_convenience: { type: DataTypes.TEXT, allowNull: true, field: 'Actual Convenience' },
  convenience: { type: DataTypes.TEXT, allowNull: true, field: 'Convenience' },
  total_amount_to_be_paid: { type: DataTypes.TEXT, allowNull: true, field: 'Total Amount to be Paid' },
  // Partial payment TDS — first "TDS 10%" column
  tds_10: { type: DataTypes.TEXT, allowNull: true, field: 'TDS 10%' },
  amount_credited_to_bank: { type: DataTypes.TEXT, allowNull: true, field: 'Amount Credited to Bank' },
  final_payment_sessions: { type: DataTypes.TEXT, allowNull: true, field: 'Number of sessions for Final Payment' },
  honorarium_f: { type: DataTypes.TEXT, allowNull: true, field: 'Honorarium(F)' },
  gst_18_f: { type: DataTypes.TEXT, allowNull: true, field: 'GST 18%(F)' },
  total_honorarium_f: { type: DataTypes.TEXT, allowNull: true, field: 'Total Honorarium(F)' },
  convenience_f: { type: DataTypes.TEXT, allowNull: true, field: 'Convenience(F)' },
  total_amount_f: { type: DataTypes.TEXT, allowNull: true, field: 'Total Amount to be Paid(F)' },
  // Final payment columns — second "Petrol Invoice" and second "TDS 10%"
  // stored in DB as "Petrol Invoice" and "TDS 10%.1"
  petrol_invoice: { type: DataTypes.TEXT, allowNull: true, field: 'Petrol Invoice' },
  tds_10_1: { type: DataTypes.TEXT, allowNull: true, field: 'TDS 10%.1' },
  total_amount_credited: { type: DataTypes.TEXT, allowNull: true, field: 'Total Amount credited to Bank' },
  as_per_account: { type: DataTypes.TEXT, allowNull: true, field: 'As per Account Department' },
  faculty_coming_from: { type: DataTypes.TEXT, allowNull: true, field: 'Faculty Coming From' },
  signing_authority: { type: DataTypes.TEXT, allowNull: true, field: 'Signing Authorities Name' },
  designation: { type: DataTypes.TEXT, allowNull: true, field: 'Designation' },
  school: { type: DataTypes.TEXT, allowNull: true, field: 'School' },
  program_manager: { type: DataTypes.TEXT, allowNull: true, field: 'Program Manager' },
  type_of_payment: { type: DataTypes.TEXT, allowNull: true, field: 'Type of Payment' },
  remarks: { type: DataTypes.TEXT, allowNull: true, field: 'Remarks' },
}, {
  schema: 'app',
  tableName: 'visiting_faculty_payment',
  timestamps: false,
  indexes: [
    { fields: ['Faculty Name'] },
    { fields: ['Semester'] },
    { fields: ['Course Code'] },
    { fields: ['Course Offering ID'] },
  ],
});

module.exports = VisitingFacultyPayment;