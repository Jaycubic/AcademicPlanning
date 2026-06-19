// src/components/annexureStudentCourses/constants.js
//
// Shared tokens so every sub-component of the dashboard speaks the same
// visual language as the rest of the app (see AuditCommunicationDashboard).

export const FILTERABLE_COLUMNS = [
  'batch', 'academic_year', 'semester', 'course_code', 'year',
  'attribute', 'department', 'area',
];

export const COLUMN_LABELS = {
  batch: 'Batch',
  academic_year: 'Academic Year',
  semester: 'Semester',
  course_code: 'Course Code',
  year: 'Year',
  attribute: 'Attribute',
  department: 'Department',
  area: 'Area',
};

// Core enterprise palette — matches the slate/blue system already used
// across the app's dashboards.
export const TOKENS = {
  pageBg: '#F1F5F9',
  cardBorder: '#E2E8F0',
  borderStrong: '#CBD5E1',
  titleColor: '#0F172A',
  textMuted: '#64748B',
  textFaint: '#94A3B8',
  gradientBg: 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)',
  hoverBg: '#F8FAFC',
};

// One accent per statistic, used consistently for icon chip + mini bars +
// "view all" link so each metric stays visually identifiable at a glance.
export const STAT_ACCENTS = {
  department: { solid: '#4F46E5', soft: '#EEF2FF', text: '#4338CA' },
  classSize: { solid: '#7C3AED', soft: '#F5F3FF', text: '#6D28D9' },
  coreCredits: { solid: '#059669', soft: '#ECFDF5', text: '#047857' },
  area: { solid: '#D97706', soft: '#FFFBEB', text: '#B45309' },
  batch: { solid: '#0EA5E9', soft: '#F0F9FF', text: '#0369A1' },
};

export const isCore = (attribute) =>
  String(attribute || '').trim().toUpperCase() === 'CORE';
