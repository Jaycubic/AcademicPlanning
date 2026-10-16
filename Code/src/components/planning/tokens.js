// src/components/planning/tokens.js
/**
 * Planning UI design tokens.
 * Re-exports AnnexureStudent tokens for visual consistency,
 * then adds planning-specific token tables.
 */
export { TOKENS, STAT_ACCENTS } from '../annexureStudentCourses/constants';

// ---------------------------------------------------------------------------
// Cycle status token table  { label, colorScheme, order }
// ---------------------------------------------------------------------------
export const CYCLE_STATUS = {
  DRAFT:          { label: 'Draft',          colorScheme: 'gray',   order: 0 },
  DEMAND_READY:   { label: 'Demand Ready',   colorScheme: 'blue',   order: 1 },
  SECTIONED:      { label: 'Sectioned',      colorScheme: 'cyan',   order: 2 },
  FACULTY_ENTRY:  { label: 'Faculty Entry',  colorScheme: 'yellow', order: 3 },
  UNDER_REVIEW:   { label: 'Under Review',   colorScheme: 'orange', order: 4 },
  LOCKED:         { label: 'Locked',         colorScheme: 'green',  order: 5 },
};

// Ordered list for stepper
export const CYCLE_STEPS = ['DRAFT', 'DEMAND_READY', 'SECTIONED', 'FACULTY_ENTRY', 'UNDER_REVIEW', 'LOCKED'];

// ---------------------------------------------------------------------------
// Submission status token table
// ---------------------------------------------------------------------------
export const SUBMISSION_STATUS = {
  OPEN:      { label: 'Open',      colorScheme: 'gray' },
  SUBMITTED: { label: 'Submitted', colorScheme: 'blue' },
  RETURNED:  { label: 'Returned',  colorScheme: 'red' },
  APPROVED:  { label: 'Approved',  colorScheme: 'green' },
};

// ---------------------------------------------------------------------------
// Stage status token table
// ---------------------------------------------------------------------------
export const STAGE_STATUS = {
  NOT_STARTED: { label: 'Not Started', colorScheme: 'gray' },
  IN_PROGRESS: { label: 'In Progress', colorScheme: 'blue' },
  COMPLETED:   { label: 'Completed',   colorScheme: 'green' },
  REOPENED:    { label: 'Reopened',    colorScheme: 'purple' },
};

// ---------------------------------------------------------------------------
// Section/offering source colours
// ---------------------------------------------------------------------------
export const SOURCE_COLORS = {
  ENGINE:       'blue',
  DEMAND:       'blue',
  MANUAL:       'purple',
  COPY_FORWARD: 'teal',
  XLSX:         'orange',
};

// ---------------------------------------------------------------------------
// Finding severity colours
// ---------------------------------------------------------------------------
export const SEVERITY_COLORS = {
  ERROR: 'red',
  WARN:  'orange',
  INFO:  'blue',
};

// ---------------------------------------------------------------------------
// Faculty type colours (duplicated from utils for component import convenience)
// ---------------------------------------------------------------------------
export const FACULTY_TYPE_COLORS = {
  Regular:            'blue',
  Visiting:           'orange',
  Adjunct:            'purple',
  'Academic Specialist': 'teal',
};

// ---------------------------------------------------------------------------
// Validation rule human titles (V001–V014)
// ---------------------------------------------------------------------------
export const FINDING_RULE_TITLES = {
  V001: 'Missing section ID',
  V002: 'Capacity under demand',
  V003: 'No demand recorded',
  V004: 'Owner unresolved',
  V005: 'Credit split invalid',
  V006: 'Capacity conflict',
  V007: 'Attribute mixed',
  V008: 'Copied inactive faculty',
  V009: 'No section ID rule matched',
  V010: 'Blank capacity',
  V011: 'Primary faculty missing',
  V012: 'Primary faculty TBD',
  V013: 'Secondary faculty credits invalid',
  V014: 'Unlinked faculty name',
};
