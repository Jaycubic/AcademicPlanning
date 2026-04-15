// server/models/associations.js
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