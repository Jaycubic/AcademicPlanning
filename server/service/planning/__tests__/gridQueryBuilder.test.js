// server/service/planning/__tests__/gridQueryBuilder.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  buildOfferingsQuery,
  buildSectionsQuery,
  buildUniqueQuery,
} = require('../gridQueryBuilder');

test('gridQueryBuilder: buildOfferingsQuery produces parameterised SQL with no user text in SQL', () => {
  const query = {
    q: 'ACCT201',
    batch: 'UGLE2026,UGLE2027',
    semester: 'Sem-3',
    department_id: '7,8',
    school_id: '2',
    source: 'DEMAND',
    status: 'ACTIVE',
    has_sections: 'true',
    under_capacity: 'true',
    flag: 'needs_resection,no_demand',
    page: '2',
    limit: '25',
    sortField: 'gap',
    sortDir: 'DESC',
  };

  const { dataSql, countSql, replacements, limit, offset, page } = buildOfferingsQuery({
    cycleId: 10,
    query,
  });

  // Verify parameters in replacements
  assert.equal(replacements.cycle_id, 10);
  assert.equal(replacements.q, '%ACCT201%');
  assert.deepEqual(replacements.batch_in, ['UGLE2026', 'UGLE2027']);
  assert.deepEqual(replacements.semester_in, ['Sem-3']);
  assert.deepEqual(replacements.dept_id_in, [7, 8]);
  assert.deepEqual(replacements.school_id_in, [2]);
  assert.deepEqual(replacements.source_in, ['DEMAND']);
  assert.deepEqual(replacements.status_in, ['ACTIVE']);
  assert.equal(limit, 25);
  assert.equal(offset, 25);
  assert.equal(page, 2);

  // Assert NO raw user strings are concatenated into the SQL
  assert.equal(dataSql.includes('ACCT201'), false, 'Raw course query should not appear in dataSql');
  assert.equal(dataSql.includes('UGLE2026'), false, 'Raw batch should not appear in dataSql');
  assert.equal(dataSql.includes('Sem-3'), false, 'Raw semester should not appear in dataSql');
  assert.equal(countSql.includes('ACCT201'), false, 'Raw course query should not appear in countSql');

  // Verify parameter markers are present
  assert.match(dataSql, /o\.cycle_id = :cycle_id/);
  assert.match(dataSql, /o\.course_code ILIKE :q/);
  assert.match(dataSql, /o\.batch IN \(:batch_in\)/);
  assert.match(dataSql, /o\.semester IN \(:semester_in\)/);
  assert.match(dataSql, /o\.department_id IN \(:dept_id_in\)/);
  assert.match(dataSql, /o\.school_id IN \(:school_id_in\)/);
  assert.match(dataSql, /ORDER BY \(lat\.capacity_total - o\.demand_count\) DESC/);
});

test('gridQueryBuilder: buildOfferingsQuery falls back to default sort on unknown sortField', () => {
  const query = {
    sortField: 'unknown_column_injection; DROP TABLE plan_offering;',
    sortDir: 'ASC',
  };

  const { dataSql } = buildOfferingsQuery({
    cycleId: 1,
    query,
  });

  assert.equal(dataSql.includes('unknown_column_injection'), false);
  assert.match(dataSql, /ORDER BY o\.batch ASC, o\.semester_no ASC NULLS LAST, o\.course_code ASC/);
});

test('gridQueryBuilder: buildSectionsQuery produces parameterised SQL with section filters', () => {
  const query = {
    q: 'Intro',
    section_id: 'UGSEM3',
    offering_id: '42',
    section_id_missing: 'true',
    batch: 'UG2025',
    faculty_status: 'tbd,missing',
    employment_type: 'Regular',
    has_remark: 'true',
    locked: 'true',
    merged: 'false',
    under_capacity: 'true',
    sortField: 'capacity',
    sortDir: 'DESC',
  };

  const { dataSql, countSql, replacements } = buildSectionsQuery({
    cycleId: 5,
    query,
  });

  // Verify replacements
  assert.equal(replacements.cycle_id, 5);
  assert.equal(replacements.offering_id, 42);
  assert.equal(replacements.q, '%Intro%');
  assert.equal(replacements.section_id_prefix, 'UGSEM3%');
  assert.deepEqual(replacements.batch_in, ['UG2025']);
  assert.deepEqual(replacements.emp_type_in, ['Regular']);

  // Assert NO raw user strings in SQL
  assert.equal(dataSql.includes('Intro'), false);
  assert.equal(dataSql.includes('UGSEM3'), false);
  assert.equal(dataSql.includes('Regular'), false);

  // Verify SQL conditions
  assert.match(dataSql, /sec\.offering_id = :offering_id/);
  assert.match(dataSql, /sec\.section_id IS NULL/);
  assert.match(dataSql, /sec\.section_id ILIKE :section_id_prefix/);
  assert.match(dataSql, /p\.is_tbd = true/);
  assert.match(dataSql, /p\.id IS NULL/);
  assert.match(dataSql, /sec\.locked = true/);
  assert.match(dataSql, /sec\.is_merged = false/);
  assert.match(dataSql, /ORDER BY sec\.capacity DESC/);
});

test('gridQueryBuilder: buildSectionsQuery falls back to default sort on unknown sortField', () => {
  const query = {
    sortField: 'some_arbitrary_field',
  };

  const { dataSql } = buildSectionsQuery({
    cycleId: 1,
    query,
  });

  assert.equal(dataSql.includes('some_arbitrary_field'), false);
  assert.match(dataSql, /ORDER BY sec\.batch ASC, o\.semester_no ASC NULLS LAST, sec\.course_code ASC, sec\.seq ASC/);
});

test('gridQueryBuilder: buildUniqueQuery whitelists allowed columns and rejects unknown ones', () => {
  // Allowed column
  const allowed = buildUniqueQuery({
    cycleId: 1,
    column: 'department',
    search: 'Bus',
  });
  assert.ok(allowed);
  assert.match(allowed.sql, /o\.department AS val/);
  assert.equal(allowed.replacements.search, '%Bus%');
  assert.equal(allowed.sql.includes('Bus'), false);

  // Disallowed column
  const disallowed = buildUniqueQuery({
    cycleId: 1,
    column: 'password_hash',
  });
  assert.equal(disallowed, null);
});
