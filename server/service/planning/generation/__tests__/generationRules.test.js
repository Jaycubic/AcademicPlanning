// server/service/planning/generation/__tests__/generationRules.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const {
  resolveEffectiveCapacity,
  mergeAttributeValues,
  resolveMajorAttribute,
  resolveMinorAttribute,
  resolveAttributes,
  shouldCreateFacultyRows,
  shouldBlockGeneration,
} = require('../generationRules');

const fixturePath = path.resolve(__dirname, '../__fixtures__/capacity_cases.json');
const capacityCases = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));

test('generationRules: resolveEffectiveCapacity passes all precedence levels in capacity_cases.json', () => {
  for (const c of capacityCases) {
    const res = resolveEffectiveCapacity({
      cycle: c.cycle,
      offering: c.offering,
      policies: c.policies,
      annexureCapacity: c.annexureCapacity,
    });

    assert.equal(
      res.capacity,
      c.expected.value,
      `Capacity mismatch for ${c.description}: expected ${c.expected.value}, got ${res.capacity}`
    );
    assert.equal(
      res.source,
      c.expected.source,
      `Source mismatch for ${c.description}: expected ${c.expected.source}, got ${res.source}`
    );
  }
});

test('generationRules: mergeAttributeValues adheres to CORE_WINS priority', () => {
  assert.equal(mergeAttributeValues(['Elective', 'Core', 'Foundation Core']), 'Core');
  assert.equal(mergeAttributeValues(['Capstone', 'Elective']), 'Capstone');
  assert.equal(mergeAttributeValues(['Elective', 'Foundation Core']), 'Elective');
  assert.equal(mergeAttributeValues(['-']), null);
  assert.equal(mergeAttributeValues([]), null);
});

test('generationRules: resolveAttributes derives major and minor attributes independently', () => {
  const rows = [
    { source_type: 'MAJOR', attribute: 'Core' },
    { source_type: 'MAJOR', attribute: 'Elective' },
    { source_type: 'MINOR', attribute: 'Elective' },
  ];

  const attrs = resolveAttributes(rows);
  assert.equal(attrs.majorAttribute, 'Core');
  assert.equal(attrs.minorAttribute, 'Elective');
});

test('generationRules: shouldCreateFacultyRows always returns false (§2 Rule 3, §13)', () => {
  assert.equal(shouldCreateFacultyRows(), false);
});

test('generationRules: shouldBlockGeneration flags presence of fatal blockers', () => {
  assert.equal(shouldBlockGeneration({ blockers: [] }), false);
  assert.equal(shouldBlockGeneration({ blockers: [{ code: 'NO_ANNEXURE' }] }), true);
});
