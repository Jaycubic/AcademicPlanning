// server/service/planning/__tests__/sectionOps.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  tokenize,
  extractLettersFromSectionId,
  splitCapacityEven,
  assignLetters,
} = require('../sectionOps');

test('tokenize: splits letters into consecutive identical letter groups', () => {
  assert.deepEqual(tokenize('MNAABBCCDD'), ['M', 'N', 'AA', 'BB', 'CC', 'DD']);
  assert.deepEqual(tokenize('ABCD'), ['A', 'B', 'C', 'D']);
  assert.deepEqual(tokenize('AA'), ['AA']);
  assert.deepEqual(tokenize('A'), ['A']);
  assert.deepEqual(tokenize(''), []);
  assert.deepEqual(tokenize(null), []);
});

test('extractLettersFromSectionId: parses letter suffix from section ID', () => {
  assert.equal(extractLettersFromSectionId('UGSEM3A'), 'A');
  assert.equal(extractLettersFromSectionId('UGTERM4ABCD'), 'ABCD');
  assert.equal(extractLettersFromSectionId('UGSEM3AA'), 'AA');
  assert.equal(extractLettersFromSectionId('UGSEM3'), '');
  assert.equal(extractLettersFromSectionId(''), '');
  assert.equal(extractLettersFromSectionId(null), '');
});

test('splitCapacityEven: correctly splits capacity evenly ceil first', () => {
  // 150 split across 4 sections -> [38, 38, 37, 37]
  assert.deepEqual(splitCapacityEven(150, 4), [38, 38, 37, 37]);
  assert.equal(splitCapacityEven(150, 4).reduce((a, b) => a + b, 0), 150);

  // 101 split across 2 sections -> [51, 50]
  assert.deepEqual(splitCapacityEven(101, 2), [51, 50]);
  assert.equal(splitCapacityEven(101, 2).reduce((a, b) => a + b, 0), 101);

  // 150 split across 6 sections -> [25, 25, 25, 25, 25, 25]
  assert.deepEqual(splitCapacityEven(150, 6), [25, 25, 25, 25, 25, 25]);
  assert.equal(splitCapacityEven(150, 6).reduce((a, b) => a + b, 0), 150);

  // Edge cases
  assert.deepEqual(splitCapacityEven(0, 3), [0, 0, 0]);
  assert.deepEqual(splitCapacityEven(5, 0), []);
});

test('assignLetters: fresh assignment A, B, C', () => {
  const sections = [
    { seq: 1, section_id: null, section_letters: null },
    { seq: 2, section_id: null, section_letters: null },
    { seq: 3, section_id: null, section_letters: null },
  ];
  const rule = {
    program_prefix: 'UG',
    unit_token: 'SEM',
    number_mode: 'FROM_SEMESTER',
  };
  const parsed = { unit: 'SEM', no: 3 };

  const { sections: result } = assignLetters({
    sections,
    rule,
    parsed,
  });

  assert.equal(result[0].section_letters, 'A');
  assert.equal(result[0].section_id, 'UGSEM3A');
  assert.equal(result[1].section_letters, 'B');
  assert.equal(result[1].section_id, 'UGSEM3B');
  assert.equal(result[2].section_letters, 'C');
  assert.equal(result[2].section_id, 'UGSEM3C');
});

test('assignLetters: skipping used letter B -> A, C, D', () => {
  const sections = [
    { seq: 1, section_id: null, section_letters: null },
    { seq: 2, section_id: null, section_letters: null },
    { seq: 3, section_id: null, section_letters: null },
  ];
  const rule = {
    program_prefix: 'UG',
    unit_token: 'SEM',
    number_mode: 'FROM_SEMESTER',
  };
  const parsed = { unit: 'SEM', no: 3 };

  const { sections: result } = assignLetters({
    sections,
    used: new Set(['B']),
    rule,
    parsed,
  });

  assert.equal(result[0].section_letters, 'A');
  assert.equal(result[1].section_letters, 'C');
  assert.equal(result[2].section_letters, 'D');
});

test('assignLetters: bare to A transition when second section is added', () => {
  const sections = [
    { seq: 1, section_id: 'UGSEM3', section_letters: null },
    { seq: 2, section_id: null, section_letters: null },
  ];
  const rule = {
    program_prefix: 'UG',
    unit_token: 'SEM',
    number_mode: 'FROM_SEMESTER',
  };
  const parsed = { unit: 'SEM', no: 3 };

  const { sections: result, warnings } = assignLetters({
    sections,
    rule,
    parsed,
    singleSectionSuffix: 'NONE',
  });

  assert.equal(result[0].section_id, 'UGSEM3A');
  assert.equal(result[0].section_letters, 'A');
  assert.equal(result[1].section_id, 'UGSEM3B');
  assert.equal(result[1].section_letters, 'B');
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /renamed to UGSEM3A/i);
});

test('assignLetters: single section with suffix NONE produces bare ID', () => {
  const sections = [{ seq: 1, section_id: null, section_letters: null }];
  const rule = {
    program_prefix: 'UG',
    unit_token: 'SEM',
    number_mode: 'FROM_SEMESTER',
  };
  const parsed = { unit: 'SEM', no: 3 };

  const { sections: result } = assignLetters({
    sections,
    rule,
    parsed,
    singleSectionSuffix: 'NONE',
  });

  assert.equal(result[0].section_id, 'UGSEM3');
  assert.equal(result[0].section_letters, null);
});

test('assignLetters: passing AA after Z', () => {
  // Pre-fill used with A through Z
  const used = new Set();
  for (let i = 0; i < 26; i++) {
    used.add(String.fromCharCode(65 + i));
  }

  const sections = [{ seq: 27, section_id: null, section_letters: null }];
  const rule = {
    program_prefix: 'UG',
    unit_token: 'SEM',
    number_mode: 'FROM_SEMESTER',
  };
  const parsed = { unit: 'SEM', no: 3 };

  const { sections: result } = assignLetters({
    sections,
    used,
    rule,
    parsed,
    singleSectionSuffix: 'A',
  });

  assert.equal(result[0].section_letters, 'AA');
  assert.equal(result[0].section_id, 'UGSEM3AA');
});
