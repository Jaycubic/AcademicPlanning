// server/service/planning/__tests__/rustPlanningContract.test.js
// Node/Rust contract tests for Phase 3 stateless section engine.
// Tests the integration between Node and the Rust planning service.

'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert');
const { computeSectionPlanStateless } = require('../rustPlanningProxy');
const { buildSectioningPayload } = require('../generation/sectioningPayload');
const { applySectioningResult } = require('../generation/applySectioningResult');

describe('Rust Planning Contract Tests', () => {
  
  test('buildSectioningPayload creates valid payload structure', () => {
    const plan = {
      offerings: [
        {
          key: 'UGLE2026|Sem-3|ACCT201',
          batch: 'UGLE2026',
          semester: 'Sem-3',
          courseCode: 'ACCT201',
          demandCount: 300,
          capacity: 40,
        },
      ],
    };

    const payload = buildSectioningPayload(plan, [], []);

    assert.strictEqual(payload.version, '1');
    assert.ok(payload.defaults);
    assert.ok(payload.letter_sets);
    assert.ok(payload.offerings);
    assert.strictEqual(payload.offerings.length, 1);
    assert.deepStrictEqual(payload.offerings[0], {
      key: 'UGLE2026|Sem-3|ACCT201',
      batch: 'UGLE2026',
      semester: 'Sem-3',
      course_code: 'ACCT201',
      demand_count: 300,
      capacity: 40,
      section_prefix: 'UGSEM',
    });
  });

  test('buildSectioningPayload handles empty offerings', () => {
    const plan = { offerings: [] };
    const payload = buildSectioningPayload(plan, [], []);

    assert.strictEqual(payload.offerings.length, 0);
  });

  test('buildLetterSets defaults to A-Z when no section coding provided', () => {
    const letterSets = buildSectioningPayload({ offerings: [] }, [], []).letter_sets;

    assert.strictEqual(letterSets.length, 1);
    assert.strictEqual(letterSets[0].code, 'DEFAULT');
    assert.strictEqual(letterSets[0].letters.length, 26);
    assert.strictEqual(letterSets[0].letters[0], 'A');
    assert.strictEqual(letterSets[0].letters[25], 'Z');
  });

  test('applySectioningResult merges sections into Plan IR', () => {
    const plan = {
      offerings: [
        {
          key: 'UGLE2026|Sem-3|ACCT201',
          batch: 'UGLE2026',
          semester: 'Sem-3',
          courseCode: 'ACCT201',
          demandCount: 300,
          capacity: 40,
          source: 'DEMAND',
          sections: [],
        },
      ],
    };

    const rustResult = {
      version: '1',
      offerings: [
        {
          key: 'UGLE2026|Sem-3|ACCT201',
          sections: [
            { seq: 1, section_id: 'UGSEM3A', section_letters: 'A', capacity: 40, enrolled: 40 },
            { seq: 2, section_id: 'UGSEM3B', section_letters: 'B', capacity: 40, enrolled: 40 },
          ],
        },
      ],
      warnings: [],
    };

    const updated = applySectioningResult(plan, rustResult);

    assert.strictEqual(updated.offerings.length, 1);
    assert.strictEqual(updated.offerings[0].sections.length, 2);
    assert.deepStrictEqual(updated.offerings[0].sections[0], {
      seq: 1,
      sectionId: 'UGSEM3A',
      sectionLetters: 'A',
      capacity: 40,
      enrolled: 40,
      faculty: [],
    });
    // Original metadata preserved
    assert.strictEqual(updated.offerings[0].batch, 'UGLE2026');
    assert.strictEqual(updated.offerings[0].source, 'DEMAND');
  });

  test('applySectioningResult rejects missing output for input offering', () => {
    const plan = {
      offerings: [
        { key: 'UGLE2026|Sem-3|ACCT201', sections: [] },
      ],
    };

    const rustResult = {
      version: '1',
      offerings: [],
      warnings: [],
    };

    assert.throws(
      () => applySectioningResult(plan, rustResult),
      /Missing output for input offering: UGLE2026\|Sem-3\|ACCT201/
    );
  });

  test('applySectioningResult rejects extra output offering', () => {
    const plan = {
      offerings: [],
    };

    const rustResult = {
      version: '1',
      offerings: [
        { key: 'UGLE2026|Sem-3|ACCT201', sections: [] },
      ],
      warnings: [],
    };

    assert.throws(
      () => applySectioningResult(plan, rustResult),
      /Extra output offering not in input: UGLE2026\|Sem-3\|ACCT201/
    );
  });

  test('applySectioningResult ensures faculty arrays are empty', () => {
    const plan = {
      offerings: [
        { key: 'UGLE2026|Sem-3|ACCT201', sections: [] },
      ],
    };

    const rustResult = {
      version: '1',
      offerings: [
        {
          key: 'UGLE2026|Sem-3|ACCT201',
          sections: [
            { seq: 1, section_id: 'UGSEM3A', section_letters: 'A', capacity: 40, enrolled: 40 },
          ],
        },
      ],
      warnings: [],
    };

    const updated = applySectioningResult(plan, rustResult);

    assert.deepStrictEqual(updated.offerings[0].sections[0].faculty, []);
  });

  test('buildSectionPrefix handles UG batches with Sem', () => {
    const offering = { batch: 'UGLE2026', semester: 'Sem-3' };
    const prefix = buildSectioningPayload({ offerings: [offering] }, [], [])
      .offerings[0].section_prefix;
    
    assert.strictEqual(prefix, 'UGSEM');
  });

  test('buildSectionPrefix handles UG batches with Term', () => {
    const offering = { batch: 'UGLE2026', semester: 'Term-3' };
    const prefix = buildSectioningPayload({ offerings: [offering] }, [], [])
      .offerings[0].section_prefix;
    
    assert.strictEqual(prefix, 'UGTERM');
  });

  test('buildSectionPrefix handles PG batches', () => {
    const offering = { batch: 'PGB2026', semester: 'Sem-1' };
    const prefix = buildSectioningPayload({ offerings: [offering] }, [], [])
      .offerings[0].section_prefix;
    
    assert.strictEqual(prefix, 'PGSEM');
  });
});
