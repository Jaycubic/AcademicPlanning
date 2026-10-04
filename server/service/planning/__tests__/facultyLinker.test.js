// server/service/planning/__tests__/facultyLinker.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createFacultyLinker } = require('../facultyLinker');

const mockFaculty = [
  { id: 1, name: 'Nehal Shah', department_id: 10, active: 'yes', regular_visiting: 'Regular' },
  { id: 2, name: 'Amit Kumar', department_id: 10, active: 'yes', regular_visiting: 'Regular' },
  { id: 3, name: 'Amit Kumar', department_id: 20, active: 'yes', regular_visiting: 'Visiting' },
  { id: 4, name: 'Purvi Patel', department_id: 10, active: 'yes', regular_visiting: 'Regular' },
  { id: 5, name: 'Subhadra Rao', department_id: 10, active: 'yes', regular_visiting: 'Regular' },
];

const mockAliases = [
  { alias_norm: 'nehal k shah', faculty_id: 1 },
];

const linker = createFacultyLinker(mockFaculty, mockAliases);

test('facultyLinker: TBD and empty inputs', () => {
  assert.deepEqual(linker.link('TBD'), { faculty_id: null, is_tbd: true, confidence: 'NONE' });
  assert.deepEqual(linker.link(''), { faculty_id: null, is_tbd: true, confidence: 'NONE' });
  assert.deepEqual(linker.link(null), { faculty_id: null, is_tbd: true, confidence: 'NONE' });
});

test('facultyLinker: exact matching strips titles and is token-order independent', () => {
  assert.deepEqual(linker.link('Prof. Nehal Shah'), { faculty_id: 1, is_tbd: false, confidence: 'EXACT' });
  assert.deepEqual(linker.link('Shah, Nehal'), { faculty_id: 1, is_tbd: false, confidence: 'EXACT' });
  assert.deepEqual(linker.link('Dr. Nehal Shah'), { faculty_id: 1, is_tbd: false, confidence: 'EXACT' });
});

test('facultyLinker: alias matching', () => {
  assert.deepEqual(linker.link('Prof. Nehal K Shah'), { faculty_id: 1, is_tbd: false, confidence: 'ALIAS' });
});

test('facultyLinker: ambiguous name disambiguated by departmentId', () => {
  // Without dept -> AMBIGUOUS
  assert.deepEqual(linker.link('Amit Kumar'), { faculty_id: null, is_tbd: false, confidence: 'AMBIGUOUS' });

  // With dept 10 -> EXACT_DEPT
  assert.deepEqual(linker.link('Amit Kumar', { departmentId: 10 }), { faculty_id: 2, is_tbd: false, confidence: 'EXACT_DEPT' });

  // With dept 20 -> EXACT_DEPT
  assert.deepEqual(linker.link('Amit Kumar', { departmentId: 20 }), { faculty_id: 3, is_tbd: false, confidence: 'EXACT_DEPT' });
});

test('facultyLinker: joint names return NONE without linking', () => {
  assert.deepEqual(
    linker.link('Prof. Purvi & Prof. Subhadra'),
    { faculty_id: null, is_tbd: false, confidence: 'NONE' }
  );
  assert.deepEqual(
    linker.link('Prof. Purvi / Prof. Subhadra'),
    { faculty_id: null, is_tbd: false, confidence: 'NONE' }
  );
});
