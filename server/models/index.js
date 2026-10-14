const sequelize = require('../config/connection');
const User = require('./User');
const Role = require('./Role');
const RoleSetting = require('./RoleSetting');
const YjsDocument = require('./YjsDocument');
const SportsAttendance = require('./SportsAttendance');
const SportsAttendanceOverride = require('./SportsAttendanceOverride');
const SportsGradeOverride = require('./SportsGradeOverride');
const SportsSpecialExemption = require('./SportsSpecialExemption');
const SportsMasterClassEvent = require('./SportsMasterClassEvent');
const SportsMasterClassRegistration = require('./SportsMasterClassRegistration');
const SportsMasterClassAttendanceBoost = require('./SportsMasterClassAttendanceBoost');
const SportsMasterClassQrCode = require('./SportsMasterClassQrCode');
const SportsMasterClassRegistrationSettings = require('./SportsMasterClassRegistrationSettings');
const SportsMasterClassPaymentProcessing = require('./SportsMasterClassPaymentProcessing');
const SportsLoadedAttendance = require('./SportsLoadedAttendance');

const SportsMasterClassAttendanceOverride = require('./SportsMasterClassAttendanceOverride');

// Define associations
User.belongsTo(Role, {
  foreignKey: 'role_id',
  onUpdate: 'NO ACTION',
  onDelete: 'SET NULL',
});

Role.hasMany(User, {
  foreignKey: 'role_id',
  onUpdate: 'NO ACTION',
  onDelete: 'SET NULL',
});

RoleSetting.belongsTo(Role, {
  foreignKey: 'role_id',
  onUpdate: 'NO ACTION',
  onDelete: 'CASCADE',
});

Role.hasMany(RoleSetting, {
  foreignKey: 'role_id',
  onUpdate: 'NO ACTION',
  onDelete: 'CASCADE',
});

// Export the sequelize instance and models
module.exports = {
  sequelize,
  User,
  Role,
  RoleSetting,
  YjsDocument,
  SportsAttendance,
  SportsAttendanceOverride,
  SportsGradeOverride,
  SportsSpecialExemption,
  SportsLoadedAttendance,
  SportsMasterClassEvent,
  SportsMasterClassRegistration,
  SportsMasterClassAttendanceBoost,
  SportsMasterClassAttendanceOverride,
  SportsMasterClassQrCode,
  SportsMasterClassRegistrationSettings,
  SportsMasterClassPaymentProcessing,
};

// Optional: Sync models with database (use in development)
// sequelize.sync({ alter: true }).then(() => {
//   console.log('Database & tables created/updated!');
// });