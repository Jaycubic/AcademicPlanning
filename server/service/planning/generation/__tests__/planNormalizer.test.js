// server/service/planning/generation/__tests__/planNormalizer.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizeCredits,
  normalizeSemester,
  buildOfferingKey,
  buildSectionKey,
  normalizeOfferings,
} = require('../planNormalizer');

test('planNormalizer: buildOfferingKey formats canonical key batch|semester|course_code', () => {
  const key = buildOfferingKey({
    batch: 'UGLE2026',
    semester: 'Sem 3',
    courseCode: 'cs101',
  });
  assert.equal(key, 'UGLE2026|Sem-3|CS101');
});

test('planNormalizer: buildSectionKey formats canonical section key', () => {
  const key = buildSectionKey(
    { sectionId: 'UGLE2026-CS101-A', seq: 1 },
    { batch: 'UGLE2026', semester: 'Sem-3', courseCode: 'CS101' },
    10
  );
  assert.equal(key, '10|UGLE2026|Sem-3|CS101|UGLE2026-CS101-A');
});

test('planNormalizer: normalizeCredits converts numbers and strings, rejects negatives', () => {
  assert.equal(normalizeCredits(4), 4);
  assert.equal(normalizeCredits('3.5'), 3.5);
  assert.equal(normalizeCredits('4.0 cr'), 4);
  assert.equal(normalizeCredits('-2'), 0);
  assert.equal(normalizeCredits(null), 0);
});

test('planNormalizer: normalizeOfferings ensures deterministic sorting order (§12)', () => {
  const raw = [
    { batch: 'UGLE2026', semester: 'Sem-3', courseCode: 'MATH101', credits: 4 },
    { batch: 'BDES2025', semester: 'Sem-5', courseCode: 'DES101', credits: 4 },
    { batch: 'UGLE2026', semester: 'Sem-1', courseCode: 'CS101', credits: 4 },
    { batch: 'UGLE2026', semester: 'Sem-3', courseCode: 'ACCT101', credits: 4 },
  ];

  const sorted = normalizeOfferings(raw);

  // Expected order:
  // 1. BDES2025 Sem-5 DES101
  // 2. UGLE2026 Sem-1 CS101
  // 3. UGLE2026 Sem-3 ACCT101
  // 4. UGLE2026 Sem-3 MATH101
  assert.equal(sorted[0].key, 'BDES2025|Sem-5|DES101');
  assert.equal(sorted[1].key, 'UGLE2026|Sem-1|CS101');
  assert.equal(sorted[2].key, 'UGLE2026|Sem-3|ACCT101');
  assert.equal(sorted[3].key, 'UGLE2026|Sem-3|MATH101');
});
