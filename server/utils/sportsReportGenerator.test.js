'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  generateIneligibleReportText,
  formatTimestampForFilename,
} = require('./sportsReportGenerator');

test('generates expected empty report when ineligibleRecords is empty', () => {
  const report = generateIneligibleReportText({
    type: 'Sports Registered Students',
    totalEvaluated: 100,
    importedCount: 100,
    ineligibleRecords: [],
  });

  assert.ok(report.includes('FLAME UNIVERSITY - SPORTS REGISTERED STUDENTS INELIGIBLE RECORDS REPORT'));
  assert.ok(report.includes('Total Records Evaluated : 100'));
  assert.ok(report.includes('Successfully Imported   : 100'));
  assert.ok(report.includes('Ineligible / Excluded   : 0'));
  assert.ok(report.includes('No ineligible records found'));
});

test('generates detailed report with specific reasons for ineligible student records', () => {
  const ineligible = [
    {
      sheet_row: 12,
      stu_num: '240951',
      student_name: 'John Doe',
      sports_course: 'Tennis',
      term: '1',
      coach_name: 'Coach A',
      reason: 'Excluded student status: LOA (Leave of Absence)',
    },
    {
      sheet_row: 18,
      stu_num: '240999',
      student_name: 'Jane Smith',
      sports_course: 'Badminton',
      term: '2',
      reason: 'Student not found in Student Tracking database (StudentData)',
    },
    {
      sheet_row: 25,
      stu_num: 'INVALID123',
      student_name: 'Bob',
      sports_course: 'Swimming',
      term: '1',
      reason: 'Invalid Student Number format: "INVALID123" (must be numeric)',
    },
  ];

  const report = generateIneligibleReportText({
    type: 'Sports Registered Students',
    totalEvaluated: 150,
    importedCount: 147,
    ineligibleRecords: ineligible,
  });

  assert.ok(report.includes('Ineligible / Excluded   : 3'));
  assert.ok(report.includes('[#1] Student Number : 240951'));
  assert.ok(report.includes('Student Name   : John Doe'));
  assert.ok(report.includes('Sport / Course : Tennis'));
  assert.ok(report.includes('Excluded student status: LOA (Leave of Absence)'));
  assert.ok(report.includes('Student not found in Student Tracking database (StudentData)'));
  assert.ok(report.includes('Invalid Student Number format: "INVALID123" (must be numeric)'));
});

test('generates Add/Drop report with added and dropped counts', () => {
  const ineligible = [
    {
      stu_num: '240123',
      sports_course: 'Football',
      enrollment_status: 'Withdrawn',
      term: 1,
      last_modified_date: '05/01/2026',
      reason: 'Student is not currently enrolled in course "Football" to withdraw',
    },
  ];

  const report = generateIneligibleReportText({
    type: 'Sports Add/Drop',
    totalEvaluated: 50,
    addedCount: 10,
    droppedCount: 5,
    ineligibleRecords: ineligible,
  });

  assert.ok(report.includes('FLAME UNIVERSITY - SPORTS ADD/DROP INELIGIBLE RECORDS REPORT'));
  assert.ok(report.includes('Added Enrollments       : 10'));
  assert.ok(report.includes('Dropped Enrollments     : 5'));
  assert.ok(report.includes('Ineligible / Excluded   : 1'));
  assert.ok(report.includes('Student is not currently enrolled in course "Football" to withdraw'));
});

test('formatTimestampForFilename produces safe filename timestamp', () => {
  const ts = formatTimestampForFilename(new Date('2026-11-02T16:30:00Z'));
  assert.match(ts, /^\d{8}_\d{6}$/);
});

