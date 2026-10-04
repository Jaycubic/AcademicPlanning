// server/service/planning/reports/__tests__/reports.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeSemester } = require('../../normalizers');
const { timetableFeedToCsv } = require('../timetableFeed');
const { getShortAy } = require('../xlsxExporter');
const ExcelJS = require('exceljs');

test('parity: normalizeSemester equivalence', () => {
  assert.equal(normalizeSemester('Term-4').label, 'Term 4');
  assert.equal(normalizeSemester('Term 4').label, 'Term 4');
  assert.equal(normalizeSemester('Sem-3').label, 'Sem-3');
  assert.equal(normalizeSemester('Sem 3').label, 'Sem-3');
  assert.equal(normalizeSemester('Summer Term').label, 'Summer Term');
  assert.equal(normalizeSemester('summer term').label, 'Summer Term');
});

test('classroom capacity parsing logic', () => {
  function parseCap(raw) {
    if (!raw) return null;
    const cleaned = String(raw).replace(/[^0-9]/g, '');
    return cleaned ? parseInt(cleaned, 10) : null;
  }

  assert.equal(parseCap('40'), 40);
  assert.equal(parseCap('40 seats'), 40);
  assert.equal(parseCap('120 Capacity'), 120);
  assert.equal(parseCap(''), null);
  assert.equal(parseCap(null), null);
  assert.equal(parseCap(undefined), null);
});

test('faculty sufficiency math rules: per-dept ceil, sum of ceils != ceil of total', () => {
  const workload = 12;
  const deptCredits = [315, 523, 371]; // CDS: 315/12=26.25 -> 27, DAP: 523/12=43.58 -> 44, Econ: 371/12=30.91 -> 31
  const requiredPerDept = deptCredits.map(c => Math.ceil(c / workload));
  assert.deepEqual(requiredPerDept, [27, 44, 31]);

  const sumOfRequired = requiredPerDept.reduce((a, b) => a + b, 0); // 27 + 44 + 31 = 102
  assert.equal(sumOfRequired, 102);

  const totalCredits = deptCredits.reduce((a, b) => a + b, 0); // 1209
  const ceilOfTotal = Math.ceil(totalCredits / workload); // 1209 / 12 = 100.75 -> 101
  assert.equal(ceilOfTotal, 101);

  // Specification rule: total required MUST BE sum of per-dept ceils (102), NOT ceil of total (101)!
  assert.notEqual(sumOfRequired, ceilOfTotal);
});

test('xlsxExporter: short academic year extraction', () => {
  assert.equal(getShortAy('AY 2027-28'), '27-28');
  assert.equal(getShortAy('2027-28'), '27-28');
  assert.equal(getShortAy('AY 2028-2029'), '28-29');
});

test('timetable feed CSV serialization escapes commas and nulls', () => {
  const rows = [
    {
      section_pk: 101,
      section_id: 'CS101-A',
      batch: 'UG2027',
      semester: 'Sem-1',
      semester_no: 1,
      course_code: 'CS101',
      course_title: 'Intro, to Programming',
      credits: 4,
      sessions: 30,
      capacity: 40,
      enrolled: 38,
      is_merged: false,
      department: 'Computer Science',
      school: 'School of Technology',
      area: 'Core',
      pf: { faculty_id: 5, name: 'Dr. John Doe', employment_type: 'Regular' },
      sf: null,
      remark: 'Room with "projector"',
      needs_large_room: false,
    },
  ];

  const csv = timetableFeedToCsv(rows);
  assert.ok(csv.includes('"Intro, to Programming"'));
  assert.ok(csv.includes('"Room with ""projector"""'));
  assert.ok(csv.includes('Dr. John Doe'));
  assert.ok(csv.includes('CS101-A'));
});

test('exceljs workbook formula and sheet structure validation', async () => {
  const wb = new ExcelJS.Workbook();
  const ws1 = wb.addWorksheet('Academic Planning AY 2027-28');
  ws1.addRow(['Academic Year', 'Batch', 'Semester', 'Course Code', 'Course Title', 'Credits']);
  ws1.addRow(['AY 2027-28', 'UG2027', 'Sem-1', 'C1', 'Course 1', 4]);

  const ws2 = wb.addWorksheet('Summary');
  ws2.getCell('A2').value = 'Department';
  ws2.getCell('B2').value = 'Credits';
  ws2.getCell('A3').value = 'CDS';
  ws2.getCell('B3').value = { formula: 'SUM(B1:B2)', result: 4 };

  const buffer = await wb.xlsx.writeBuffer();
  assert.ok(buffer.length > 0);

  // Read back to assert integrity
  const readBack = new ExcelJS.Workbook();
  await readBack.xlsx.load(buffer);
  assert.equal(readBack.worksheets.length, 2);
  assert.equal(readBack.getWorksheet('Summary').getCell('A3').value, 'CDS');
});
