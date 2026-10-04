// server/service/planning/__tests__/sectionIdBuilder.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { resolveRule, buildSectionId } = require('../sectionIdBuilder');
const { normalizeSemester } = require('../normalizers');
const fixture = require('../__fixtures__/section_id_vectors.json');

const SEED_RULES = [
  { priority: 10, batch_regex: '^UGLE\\d{4}/BDES\\d{4}$', unit_regex: 'TERM', program_prefix: 'UG', unit_token: 'TERM', number_mode: 'FIXED', fixed_number: 4, enabled: true },
  { priority: 20, batch_regex: '^(UGLE|BDES)\\d{4}$', unit_regex: 'TERM', program_prefix: 'UG', unit_token: 'TERM', number_mode: 'FROM_SEMESTER', enabled: true },
  { priority: 30, batch_regex: '^(UGLE|BDES)\\d{4}$', unit_regex: 'SEM', program_prefix: 'UG', unit_token: 'SEM', number_mode: 'FROM_SEMESTER', enabled: true },
  { priority: 40, batch_regex: '^PG[BC]\\d{4}$', unit_regex: 'TERM', program_prefix: 'PG', unit_token: 'TERM', number_mode: 'FROM_SEMESTER', enabled: true },
  { priority: 50, batch_regex: '^PGPEI\\d{4}$', unit_regex: 'TERM', program_prefix: 'PGPEI', unit_token: 'T', number_mode: 'FROM_SEMESTER', enabled: true },
  { priority: 60, batch_regex: '^MSC\\d{4}$', unit_regex: 'SEM', program_prefix: 'MSC', unit_token: 'SEM', number_mode: 'FROM_SEMESTER', enabled: true },
  { priority: 70, batch_regex: '^PHD\\d{4}$', unit_regex: 'SEM', program_prefix: 'PHD', unit_token: 'SEM', number_mode: 'FROM_SEMESTER', enabled: true },
];

test('sectionIdBuilder: all vectors in section_id_vectors.json pass', () => {
  for (const item of fixture.ids) {
    const parsedSem = normalizeSemester(item.semester);
    const rule = resolveRule(SEED_RULES, item.batch, parsedSem);

    const actual = buildSectionId(rule, parsedSem, item.letters, {
      totalSections: item.total,
      singleSectionSuffix: 'NONE',
    });

    assert.equal(
      actual,
      item.expect,
      `Failed for batch=${item.batch}, sem=${item.semester}, total=${item.total}. Expected ${item.expect}, got ${actual}`
    );
  }
});
