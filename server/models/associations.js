/// server/models/associations.js
//
// Import this file ONCE in your server entry point (app.js / server.js) AFTER
// all models have been required, so Sequelize can resolve the foreign keys.
//
// Example in app.js:
//   require('./models/associations');

const CommentAnalysis           = require('./CommentAnalysis');
const EndTermSemFacultyFeedback = require('./EndTermSemFacultyFeedback');
const AuditSnapshot             = require('./AuditSnapshot');
const EmailConfiguration        = require('./EmailConfiguration');
const StudentCommunicationLog   = require('./StudentCommunicationLog');

// One feedback row → one analysis row
EndTermSemFacultyFeedback.hasOne(CommentAnalysis, {
  foreignKey: 'feedback_id',
  as:         'analysis',
});

// The analysis belongs to a feedback row
CommentAnalysis.belongsTo(EndTermSemFacultyFeedback, {
  foreignKey: 'feedback_id',
  as:         'feedback',
});

// AuditSnapshot → many communication logs
AuditSnapshot.hasMany(StudentCommunicationLog, {
  foreignKey: 'snapshot_id',
  as:         'communicationLogs',
});
StudentCommunicationLog.belongsTo(AuditSnapshot, {
  foreignKey: 'snapshot_id',
  as:         'snapshot',
});

// EmailConfiguration → many communication logs
EmailConfiguration.hasMany(StudentCommunicationLog, {
  foreignKey: 'email_config_id',
  as:         'communicationLogs',
});
StudentCommunicationLog.belongsTo(EmailConfiguration, {
  foreignKey: 'email_config_id',
  as:         'emailConfiguration',
});

// MasterClass Event ↔ Registrations
const SportsMasterClassEvent = require('./SportsMasterClassEvent');
const SportsMasterClassRegistration = require('./SportsMasterClassRegistration');
const SportsMasterClassAttendanceBoost = require('./SportsMasterClassAttendanceBoost');
const SportsMasterClassQrCode = require('./SportsMasterClassQrCode');

SportsMasterClassEvent.hasMany(SportsMasterClassRegistration, {
  foreignKey: 'event_uid',
  sourceKey: 'event_uid',
  as: 'registrations',
  onDelete: 'CASCADE',
});
SportsMasterClassRegistration.belongsTo(SportsMasterClassEvent, {
  foreignKey: 'event_uid',
  targetKey: 'event_uid',
  as: 'event',
});

// MasterClass Registration ↔ QR Code
SportsMasterClassQrCode.hasMany(SportsMasterClassRegistration, {
  foreignKey: 'qr_code_id',
  as: 'registrations',
  onDelete: 'SET NULL',
});
SportsMasterClassRegistration.belongsTo(SportsMasterClassQrCode, {
  foreignKey: 'qr_code_id',
  as: 'qrCode',
});

// MasterClass Registration ↔ Attendance Boost
SportsMasterClassRegistration.hasOne(SportsMasterClassAttendanceBoost, {
  foreignKey: 'registration_id',
  as: 'boost',
  onDelete: 'CASCADE',
});
SportsMasterClassAttendanceBoost.belongsTo(SportsMasterClassRegistration, {
  foreignKey: 'registration_id',
  as: 'registration',
});

// MasterClass Registration ↔ Payment Processing (OCR + Drive)
const SportsMasterClassPaymentProcessing = require('./SportsMasterClassPaymentProcessing');
SportsMasterClassRegistration.hasOne(SportsMasterClassPaymentProcessing, {
  foreignKey: 'registration_id',
  as: 'paymentProcessing',
  onDelete: 'CASCADE',
});
SportsMasterClassPaymentProcessing.belongsTo(SportsMasterClassRegistration, {
  foreignKey: 'registration_id',
  as: 'registration',
});

// MasterClass Registration ↔ Attendance Override
const SportsMasterClassAttendanceOverride = require('./SportsMasterClassAttendanceOverride');
SportsMasterClassRegistration.hasOne(SportsMasterClassAttendanceOverride, {
  foreignKey: 'registration_id',
  as: 'manualOverride',
  onDelete: 'CASCADE',
});
SportsMasterClassAttendanceOverride.belongsTo(SportsMasterClassRegistration, {
  foreignKey: 'registration_id',
  as: 'registration',
});