// server/models/associations.js
//
// Import this file ONCE in your server entry point (app.js / server.js) AFTER
// all models have been required, so Sequelize can resolve the foreign keys.
//
// Example in app.js:
//   require('./models/associations');

const CommentAnalysis           = require('./CommentAnalysis');
const EndTermSemFacultyFeedback = require('./EndTermSemFacultyFeedback');

// One feedback row → one analysis row
EndTermSemFacultyFeedback.hasOne(CommentAnalysis, {
  foreignKey: 'feedback_id',
  as:         'analysis',
});

// The analysis belongs to a feedback row
// (used by commentAnalysisController.stats for filtered JOIN queries)
CommentAnalysis.belongsTo(EndTermSemFacultyFeedback, {
  foreignKey: 'feedback_id',
  as:         'feedback',
});