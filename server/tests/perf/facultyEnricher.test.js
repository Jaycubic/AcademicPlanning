'use strict';
// Faculty list enrichment: batched lookups must return exactly what the per-row findByPk version returned,
// with 3 queries per page instead of 3 per row.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createFacultyEnricher } = require('../../service/faculty/facultyEnricher');

function fakeModel(rows) {
  const calls = { findByPk: 0, findAll: 0 };
  const byId = new Map(rows.map((r) => [r.id, r]));
  return {
    calls,
    async findByPk(id) { calls.findByPk++; return id == null ? null : byId.get(Number(id)) || null; },
    async findAll({ where }) { calls.findAll++; const ids = where.id.map(Number); return rows.filter((r) => ids.includes(r.id)); },
  };
}
const School = () => fakeModel([{ id: 1, description: 'School of Business' }, { id: 2, description: 'School of Liberal Ed' }]);
const Department = () => fakeModel([{ id: 10, description: 'Economics' }]);
const Area = () => fakeModel([{ id: 100, name: 'Finance' }, { id: 101, name: 'Policy' }]);

// The original per-row implementation (oracle).
async function legacyEnrich(models, row) {
  const school = await models.School.findByPk(row.school_id);
  const department = await models.Department.findByPk(row.department_id);
  const area = await models.Area.findByPk(row.area_id);
  return {
    ...(row.get ? row.get({ plain: true }) : row),
    school: school ? { id: school.id, name: school.description } : null,
    department: department ? { id: department.id, name: department.description } : null,
    area: area ? { id: area.id, name: area.name } : null,
  };
}

const ROWS = [
  { id: 1, name: 'A', school_id: 1, department_id: 10, area_id: 100 },
  { id: 2, name: 'B', school_id: 2, department_id: null, area_id: 101 },
  { id: 3, name: 'C', school_id: 99, department_id: 10, area_id: null },          // dangling FK
  { id: 4, name: 'D', school_id: '1', department_id: undefined, area_id: 100 },  // string id
  // Sequelize instance: attribute getters on the object plus get({ plain: true })
  (() => { const d = { id: 5, name: 'E', school_id: 2, department_id: 10, area_id: 101 }; return { ...d, get: () => ({ ...d }) }; })(),
];

test('batched enrichment equals the per-row oracle, in order', async () => {
  const legacyModels = { School: School(), Department: Department(), Area: Area() };
  const expected = [];
  for (const r of ROWS) expected.push(await legacyEnrich(legacyModels, r));

  const models = { School: School(), Department: Department(), Area: Area() };
  const got = await createFacultyEnricher(models).enrichMany(ROWS);
  assert.deepEqual(got, expected);
});

test('one query per lookup table, not one per row', async () => {
  const models = { School: School(), Department: Department(), Area: Area() };
  await createFacultyEnricher(models).enrichMany(ROWS);
  for (const m of Object.values(models)) {
    assert.equal(m.calls.findByPk, 0);
    assert.equal(m.calls.findAll, 1);
  }
});

test('enrichOne matches the oracle for a single row and empty input issues no queries', async () => {
  const models = { School: School(), Department: Department(), Area: Area() };
  const e = createFacultyEnricher(models);
  assert.deepEqual(await e.enrichOne(ROWS[0]), await legacyEnrich({ School: School(), Department: Department(), Area: Area() }, ROWS[0]));
  const fresh = { School: School(), Department: Department(), Area: Area() };
  assert.deepEqual(await createFacultyEnricher(fresh).enrichMany([]), []);
  assert.equal(fresh.School.calls.findAll + fresh.Department.calls.findAll + fresh.Area.calls.findAll, 0);
});
