// server/models/planning/index.js
'use strict';

const PlanCycle = require('./PlanCycle');
const PlanCoursePolicy = require('./PlanCoursePolicy');
const PlanSectionIdRule = require('./PlanSectionIdRule');
const PlanCourseOwner = require('./PlanCourseOwner');
const PlanOffering = require('./PlanOffering');
const PlanSection = require('./PlanSection');
const PlanSectionFaculty = require('./PlanSectionFaculty');
const PlanSubmission = require('./PlanSubmission');
const PlanFacultyAlias = require('./PlanFacultyAlias');
const PlanAuditLog = require('./PlanAuditLog');
const PlanFeedbackIndex = require('./PlanFeedbackIndex');
const PlanMasterAlias = require('./PlanMasterAlias');

// Existing models for relations
const Faculty = require('../Faculty');
const Department = require('../Department');
const School = require('../School');
const Area = require('../Area');

// --- Associations ---

// Cycle <-> Offering
PlanCycle.hasMany(PlanOffering, { foreignKey: 'cycle_id', onDelete: 'CASCADE' });
PlanOffering.belongsTo(PlanCycle, { foreignKey: 'cycle_id' });

// Offering <-> Section
PlanOffering.hasMany(PlanSection, { foreignKey: 'offering_id', as: 'sections', onDelete: 'CASCADE' });
PlanSection.belongsTo(PlanOffering, { foreignKey: 'offering_id', as: 'offering' });

// Section <-> SectionFaculty
PlanSection.hasMany(PlanSectionFaculty, { foreignKey: 'section_pk', as: 'faculty', onDelete: 'CASCADE' });
PlanSectionFaculty.belongsTo(PlanSection, { foreignKey: 'section_pk' });

// SectionFaculty <-> Faculty
PlanSectionFaculty.belongsTo(Faculty, { foreignKey: 'faculty_id', as: 'facultyRecord' });

// Cycle <-> Submission
PlanCycle.hasMany(PlanSubmission, { foreignKey: 'cycle_id', onDelete: 'CASCADE' });
PlanSubmission.belongsTo(PlanCycle, { foreignKey: 'cycle_id' });
PlanSubmission.belongsTo(Department, { foreignKey: 'department_id', as: 'department' });

// Cycle <-> CoursePolicy
PlanCycle.hasMany(PlanCoursePolicy, { foreignKey: 'cycle_id', onDelete: 'CASCADE' });
PlanCoursePolicy.belongsTo(PlanCycle, { foreignKey: 'cycle_id' });

// FacultyAlias <-> Faculty
PlanFacultyAlias.belongsTo(Faculty, { foreignKey: 'faculty_id', as: 'faculty' });

// CourseOwner <-> Org entities
PlanCourseOwner.belongsTo(Department, { foreignKey: 'department_id', as: 'departmentRecord' });
PlanCourseOwner.belongsTo(School, { foreignKey: 'school_id', as: 'schoolRecord' });
PlanCourseOwner.belongsTo(Area, { foreignKey: 'area_id', as: 'areaRecord' });

// Offering <-> Org entities
PlanOffering.belongsTo(Department, { foreignKey: 'department_id', as: 'departmentRecord' });
PlanOffering.belongsTo(School, { foreignKey: 'school_id', as: 'schoolRecord' });

// Faculty <-> Department
if (!Faculty.associations?.department && !Faculty.associations?.Department) {
  Faculty.belongsTo(Department, { foreignKey: 'department_id' });
  Department.hasMany(Faculty, { foreignKey: 'department_id' });
}

module.exports = {
  PlanCycle,
  PlanCoursePolicy,
  PlanSectionIdRule,
  PlanCourseOwner,
  PlanOffering,
  PlanSection,
  PlanSectionFaculty,
  PlanSubmission,
  PlanFacultyAlias,
  PlanAuditLog,
  PlanFeedbackIndex,
  PlanMasterAlias,
};
