// server/service/planning/__tests__/sectionFindings.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { sectionFindings } = require('../sectionFindings');

test('sectionFindings: clean section with matching credits yields 0 findings', () => {
  const row = {
    credits: 3,
    pf: { faculty_id: 10, name: 'Dr. Jane Doe', type: 'Regular', credits: 2, is_tbd: false },
    sf: { faculty_id: 11, name: 'Dr. John Smith', type: 'Visiting', credits: 1, is_tbd: false },
  };

  const findings = sectionFindings(row);
  assert.equal(findings.length, 0);
});

test('sectionFindings: V005 emitted when PF present and pf+sf credits != offering credits', () => {
  const row = {
    credits: 3,
    pf: { faculty_id: 10, name: 'Dr. Jane Doe', type: 'Regular', credits: 2, is_tbd: false },
    sf: null, // Total = 2 != 3
  };

  const findings = sectionFindings(row);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].rule, 'V005');
  assert.equal(findings[0].level, 'ERROR');
  assert.ok(findings[0].message.includes('PF 2 + SF 0 ≠ 3'));
});

test('sectionFindings: V006 emitted when primary faculty is missing or TBD', () => {
  // Missing PF
  const missingRow = { credits: 3, pf: null };
  const findingsMissing = sectionFindings(missingRow, { allow_tbd_on_submit: true });
  assert.ok(findingsMissing.some(f => f.rule === 'V006' && f.level === 'WARN'));

  // TBD PF with allow_tbd_on_submit = true -> WARN
  const tbdRow = {
    credits: 3,
    pf: { faculty_id: null, name: 'TBD', is_tbd: true, credits: 3 },
  };
  const findingsWarn = sectionFindings(tbdRow, { allow_tbd_on_submit: true });
  assert.ok(findingsWarn.some(f => f.rule === 'V006' && f.level === 'WARN'));

  // TBD PF with allow_tbd_on_submit = false -> ERROR
  const findingsError = sectionFindings(tbdRow, { allow_tbd_on_submit: false });
  assert.ok(findingsError.some(f => f.rule === 'V006' && f.level === 'ERROR'));
});

test('sectionFindings: V007 emitted when secondary faculty exists without valid primary faculty', () => {
  const row = {
    credits: 3,
    pf: { faculty_id: null, is_tbd: true, credits: 1 },
    sf: { faculty_id: 12, name: 'Dr. Secondary', type: 'Regular', credits: 2, is_tbd: false },
  };

  const findings = sectionFindings(row);
  assert.ok(findings.some(f => f.rule === 'V007' && f.level === 'ERROR'));
});

test('sectionFindings: V008 emitted when named faculty has no employment type', () => {
  const row = {
    credits: 3,
    pf: { faculty_id: 10, name: 'Dr. Jane Doe', type: null, credits: 3, is_tbd: false },
  };

  const findings = sectionFindings(row);
  assert.ok(findings.some(f => f.rule === 'V008' && f.level === 'WARN'));
});
