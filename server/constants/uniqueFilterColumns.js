'use strict';
// Columns each list page may request distinct filter values for (GET .../unique?column=).
// Allowlists, because the column is used as an SQL identifier. Kept in step with the pages'
// filter popovers by tests/security/uniqueFilterColumns.test.js.
const UNIQUE_FILTER_COLUMNS = {
  degreeProgressAudit: ['enrollment_status', 'grade', 'student_name', 'term_name', 'student_id', 'course_code'],
  pgDegreeProgressAudit: ['enrollment_status', 'grade', 'student_name', 'term_name', 'student_id', 'course_code'],
  foundationCorePlanning: ['academic_year', 'batch', 'semester', 'course_code', 'course_title', 'credits', 'section_id',
    'capacity', 'major', 'minor', 'faculty_name', 'regular_visiting', 'department', 'area', 'school', 'course_offering_id'],
};

module.exports = { UNIQUE_FILTER_COLUMNS };
