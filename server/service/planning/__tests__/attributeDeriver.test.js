// server/service/planning/__tests__/attributeDeriver.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { deriveAttributes, collapseAttributes } = require('../attributeDeriver');

test('collapseAttributes: CORE_WINS priority and mixed flag', () => {
  assert.deepEqual(collapseAttributes([]), { attribute: '-', mixed: false });
  assert.deepEqual(collapseAttributes(['NA', '-']), { attribute: '-', mixed: false });
  assert.deepEqual(collapseAttributes(['Core', 'Elective']), { attribute: 'Core', mixed: true });
  assert.deepEqual(collapseAttributes(['Elective']), { attribute: 'Elective', mixed: false });
  assert.deepEqual(collapseAttributes(['core ']), { attribute: 'Core', mixed: false });
  assert.deepEqual(collapseAttributes(['Capstone', 'Core']), { attribute: 'Core', mixed: true });
  assert.deepEqual(collapseAttributes(['Capstone', 'Elective']), { attribute: 'Capstone', mixed: true });
  assert.deepEqual(collapseAttributes(['Foundation Core', 'Elective']), { attribute: 'Elective', mixed: true });
});

test('deriveAttributes: partitions rows by source_type (MAJOR vs MINOR)', () => {
  const rows = [
    { source_type: 'MAJOR', attribute: 'Core' },
    { source_type: 'SECONDARY_MAJOR', attribute: 'Elective' },
    { source_type: 'MINOR', attribute: 'Elective' },
  ];

  const res = deriveAttributes(rows);
  assert.equal(res.major_attribute, 'Core');
  assert.equal(res.minor_attribute, 'Elective');
  assert.equal(res.mixed, true); // major had Core + Elective
});

test('deriveAttributes: supports compact json_agg {t, a} keys', () => {
  const rows = [
    { t: 'MAJOR', a: 'Elective' },
    { t: 'MINOR', a: 'Core' },
  ];

  const res = deriveAttributes(rows);
  assert.equal(res.major_attribute, 'Elective');
  assert.equal(res.minor_attribute, 'Core');
  assert.equal(res.mixed, false);
});
