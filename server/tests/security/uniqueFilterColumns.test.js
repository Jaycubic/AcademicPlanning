'use strict';
// Contract: every column a page renders a filter popover for must be accepted by that page's
// GET .../unique?column= endpoint (otherwise the filter shows nothing and the API answers 400).
// The allowlists stay allowlists: the column name is interpolated as an SQL identifier.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { UNIQUE_FILTER_COLUMNS } = require('../../constants/uniqueFilterColumns');

const PAGES = {
  degreeProgressAudit: 'Code/src/features/audits/pages/DegreeProgressAudit.jsx',
  pgDegreeProgressAudit: 'Code/src/features/audits/pages/PgDegreeProgressAudit.jsx',
  foundationCorePlanning: 'Code/src/features/curriculum/pages/FoundationCorePlanning.jsx',
};
const ROOT = path.resolve(__dirname, '..', '..', '..');

for (const [key, rel] of Object.entries(PAGES)) {
  test(`${key}: every filter popover column is allowed by the API`, () => {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    const cols = [...new Set([...src.matchAll(/renderFilterPopover\('([a-z_]+)'/g)].map((m) => m[1]))];
    assert.ok(cols.length > 0, 'page has filter popovers');
    const allowed = new Set(UNIQUE_FILTER_COLUMNS[key]);
    assert.deepEqual(cols.filter((c) => !allowed.has(c)), []);
  });
}

test('allowlists contain only plain identifiers', () => {
  for (const cols of Object.values(UNIQUE_FILTER_COLUMNS)) for (const c of cols) assert.match(c, /^[a-z_]+$/);
});
