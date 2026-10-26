// server/service/planning/__tests__/normalizers.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizeSemester,
  normalizeAttribute,
  normalizeName,
  splitJointNames,
  parseCapacity,
  parseCredits,
  toTitleDept,
  normalizeBatch,
  expandBatchVariants,
} = require('../normalizers');

test('normalizeSemester: handles standard cases from §5.1', () => {
  assert.deepEqual(normalizeSemester('Sem-3'), { label: 'Sem-3', unit: 'SEM', no: 3, range: null });
  assert.deepEqual(normalizeSemester('Term-4'), { label: 'Term 4', unit: 'TERM', no: 4, range: null });
  assert.deepEqual(normalizeSemester('Term 4'), { label: 'Term 4', unit: 'TERM', no: 4, range: null });
  assert.deepEqual(normalizeSemester('term 4'), { label: 'Term 4', unit: 'TERM', no: 4, range: null });
  assert.deepEqual(normalizeSemester('Sem-1/2'), { label: 'Sem-1/2', unit: 'SEM', no: null, range: [1, 2] });
  assert.deepEqual(normalizeSemester('Sem 3/4'), { label: 'Sem 3/4', unit: 'SEM', no: null, range: [3, 4] });
  assert.deepEqual(normalizeSemester('Summer Term'), { label: 'Summer Term', unit: 'SUMMER', no: null, range: null });
  assert.equal(normalizeSemester(null).unit, null);
  assert.equal(normalizeSemester('').unit, null);
});

test('normalizeAttribute: maps attributes and handles blanks/dash', () => {
  assert.equal(normalizeAttribute('core'), 'Core');
  assert.equal(normalizeAttribute('Core'), 'Core');
  assert.equal(normalizeAttribute('CORE'), 'Core');
  assert.equal(normalizeAttribute('elective'), 'Elective');
  assert.equal(normalizeAttribute('Elective'), 'Elective');
  assert.equal(normalizeAttribute('foundation core'), 'Foundation Core');
  assert.equal(normalizeAttribute('Foundation Core'), 'Foundation Core');
  assert.equal(normalizeAttribute('capstone'), 'Capstone');
  assert.equal(normalizeAttribute('Capstone'), 'Capstone');

  assert.equal(normalizeAttribute(''), '-');
  assert.equal(normalizeAttribute(null), '-');
  assert.equal(normalizeAttribute('-'), '-');
  assert.equal(normalizeAttribute('--'), '-');
  assert.equal(normalizeAttribute('NA'), '-');
  assert.equal(normalizeAttribute('N/A'), '-');

  assert.equal(normalizeAttribute('Special Honors'), 'Special Honors');
});

test('normalizeName: strips titles, alphabetizes tokens, handles TBD', () => {
  assert.equal(normalizeName('Prof. Nehal Shah'), 'nehal shah');
  assert.equal(normalizeName('Shah, Nehal'), 'nehal shah');
  assert.equal(normalizeName('Dr. John Doe'), 'doe john');
  assert.equal(normalizeName('Professor Alice Bob'), 'alice bob');
  assert.equal(normalizeName('TBD'), '');
  assert.equal(normalizeName('tbd'), '');
  assert.equal(normalizeName(''), '');
  assert.equal(normalizeName(null), '');
});

test('splitJointNames: splits on /, &, and, ;', () => {
  assert.deepEqual(splitJointNames('Prof Sujit Shedage/Prof Faizul Haque'), [
    'Prof Sujit Shedage',
    'Prof Faizul Haque',
  ]);
  assert.deepEqual(splitJointNames('Prof. Purvi & Prof. Subhadra'), [
    'Prof. Purvi',
    'Prof. Subhadra',
  ]);
  assert.deepEqual(splitJointNames('Prof A and Prof B; Prof C'), [
    'Prof A',
    'Prof B',
    'Prof C',
  ]);
  assert.deepEqual(splitJointNames(''), []);
  assert.deepEqual(splitJointNames(null), []);
});

test('parseCapacity: parses integer and ranges with approx flag', () => {
  const range = parseCapacity('30 - 50');
  assert.ok(range);
  assert.equal(range.capacity, 50);
  assert.equal(range.value, 50);
  assert.equal(range.approx, true);
  assert.equal(Number(range), 50);

  const single = parseCapacity('40');
  assert.ok(single);
  assert.equal(single.capacity, 40);
  assert.equal(single.approx, false);
  assert.equal(Number(single), 40);

  assert.equal(parseCapacity(''), null);
  assert.equal(parseCapacity(null), null);
  assert.equal(parseCapacity('   '), null);
});

test('parseCredits: parses credits or returns NaN without throwing', () => {
  assert.equal(parseCredits('3.0'), 3.0);
  assert.equal(parseCredits('4'), 4.0);
  assert.equal(parseCredits(1.5), 1.5);
  assert.ok(isNaN(parseCredits('')));
  assert.ok(isNaN(parseCredits(null)));
  assert.ok(isNaN(parseCredits('abc')));
});

test('toTitleDept: trims only, no re-casing', () => {
  assert.equal(toTitleDept('  Computer Science and Engineering  '), 'Computer Science and Engineering');
  assert.equal(toTitleDept('EXPERIENCE DESIGN'), 'EXPERIENCE DESIGN');
  assert.equal(toTitleDept(null), '');
});

test('normalizeBatch: resolves DES to canonical BDES and handles compounds', () => {
  assert.equal(normalizeBatch('DES2023'), 'BDES2023');
  assert.equal(normalizeBatch('des2023'), 'BDES2023');
  assert.equal(normalizeBatch('DES 2023'), 'BDES2023');
  assert.equal(normalizeBatch('BDES2023'), 'BDES2023');
  assert.equal(normalizeBatch('B.DES 2023'), 'BDES2023');
  assert.equal(normalizeBatch('UGLE2027/DES2027'), 'UGLE2027/BDES2027');
  assert.equal(normalizeBatch('UGLE2027/BDES2027'), 'UGLE2027/BDES2027');
  assert.equal(normalizeBatch('DES2025/UGLE2025'), 'BDES2025/UGLE2025');
  assert.equal(normalizeBatch('UGLE2024'), 'UGLE2024');
  assert.equal(normalizeBatch('MSC2025'), 'MSC2025');
  assert.equal(normalizeBatch(''), '');
  assert.equal(normalizeBatch(null), '');
});

test('expandBatchVariants: generates canonical and alias variants for DB queries', () => {
  assert.deepEqual(expandBatchVariants(['BDES2023']).sort(), ['BDES2023', 'DES2023'].sort());
  assert.deepEqual(expandBatchVariants(['DES2023']).sort(), ['BDES2023', 'DES2023'].sort());
  assert.deepEqual(expandBatchVariants(['UGLE2024']), ['UGLE2024']);
  assert.deepEqual(expandBatchVariants(['UGLE2027/BDES2027']).sort(), ['UGLE2027/BDES2027', 'UGLE2027/DES2027'].sort());
});
