'use strict';
// Attaches { school, department, area } to faculty rows with ONE query per lookup table for the whole
// page (previously three findByPk round trips per row). Output is identical to the per-row version.

const plainOf = (row) => (row && typeof row.get === 'function' ? row.get({ plain: true }) : row);
const key = (v) => (v == null || v === '' ? null : String(v));

function createFacultyEnricher({ School, Department, Area }) {
  async function lookup(Model, rows, field) {
    const ids = [...new Set(rows.map((r) => key(r[field])).filter(Boolean))];
    if (!ids.length) return new Map();
    const found = await Model.findAll({ where: { id: ids } });
    return new Map(found.map((m) => [String(m.id), m]));
  }

  async function enrichMany(rows) {
    if (!rows || !rows.length) return [];
    const plain = rows.map(plainOf);
    const [schools, departments, areas] = await Promise.all([
      lookup(School, plain, 'school_id'),
      lookup(Department, plain, 'department_id'),
      lookup(Area, plain, 'area_id'),
    ]);
    return plain.map((p) => {
      const school = schools.get(key(p.school_id));
      const department = departments.get(key(p.department_id));
      const area = areas.get(key(p.area_id));
      return {
        ...p,
        school: school ? { id: school.id, name: school.description } : null,
        department: department ? { id: department.id, name: department.description } : null,
        area: area ? { id: area.id, name: area.name } : null,
      };
    });
  }

  return { enrichMany, enrichOne: async (row) => (await enrichMany([row]))[0] };
}

let shared;
function defaultFacultyEnricher() {
  if (!shared) {
    shared = createFacultyEnricher({
      School: require('../../models/School'),
      Department: require('../../models/Department'),
      Area: require('../../models/Area'),
    });
  }
  return shared;
}

module.exports = { createFacultyEnricher, defaultFacultyEnricher };
