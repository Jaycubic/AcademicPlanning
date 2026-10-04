// server/service/planning/facultyLinker.js
'use strict';

const { normalizeName, splitJointNames } = require('./normalizers');

/**
 * Creates an in-memory faculty linker instance from faculty records and aliases.
 * @param {Array<object>} facultyList - list of faculty objects { id, name, department_id, active, regular_visiting }
 * @param {Array<object>} aliasList - list of alias objects { alias_norm, faculty_id }
 * @returns {{ link: (rawName: string|null|undefined, options?: { departmentId?: number }) => { faculty_id: number|null, is_tbd: boolean, confidence: 'ALIAS'|'EXACT'|'EXACT_DEPT'|'AMBIGUOUS'|'NONE' } }}
 */
function createFacultyLinker(facultyList = [], aliasList = []) {
  const nameMap = new Map();
  for (const f of facultyList) {
    if (!f || !f.name) continue;
    const norm = normalizeName(f.name);
    if (!norm) continue;
    if (!nameMap.has(norm)) {
      nameMap.set(norm, []);
    }
    nameMap.get(norm).push(f);
  }

  const aliasMap = new Map();
  for (const a of aliasList) {
    if (a && a.alias_norm && a.faculty_id) {
      const key = normalizeName(a.alias_norm) || String(a.alias_norm).trim().toLowerCase();
      aliasMap.set(key, a.faculty_id);
    }
  }

  function link(rawName, options = {}) {
    if (!rawName) {
      return { faculty_id: null, is_tbd: true, confidence: 'NONE' };
    }

    const str = String(rawName).trim();
    if (!str || str.toLowerCase() === 'tbd') {
      return { faculty_id: null, is_tbd: true, confidence: 'NONE' };
    }

    // Joint names check (multiple instructors in cell) -> never link
    const parts = splitJointNames(str);
    if (parts.length > 1) {
      return { faculty_id: null, is_tbd: false, confidence: 'NONE' };
    }

    const norm = normalizeName(str);
    if (!norm) {
      return { faculty_id: null, is_tbd: true, confidence: 'NONE' };
    }

    // 1. Alias match
    if (aliasMap.has(norm)) {
      return { faculty_id: aliasMap.get(norm), is_tbd: false, confidence: 'ALIAS' };
    }

    // 2. Name matches
    const matches = nameMap.get(norm) || [];
    if (matches.length === 1) {
      return { faculty_id: matches[0].id, is_tbd: false, confidence: 'EXACT' };
    }

    if (matches.length > 1) {
      const deptId = options.departmentId ? Number(options.departmentId) : null;
      if (deptId) {
        const deptMatches = matches.filter(m => m.department_id === deptId);
        if (deptMatches.length === 1) {
          return { faculty_id: deptMatches[0].id, is_tbd: false, confidence: 'EXACT_DEPT' };
        }
      }
      return { faculty_id: null, is_tbd: false, confidence: 'AMBIGUOUS' };
    }

    return { faculty_id: null, is_tbd: false, confidence: 'NONE' };
  }

  return { link };
}

/**
 * Loads faculty and alias records from database and builds index.
 * @returns {Promise<{ link: Function }>}
 */
async function buildFacultyIndex() {
  const Faculty = require('../../models/Faculty');
  const PlanFacultyAlias = require('../../models/planning/PlanFacultyAlias');

  const [facultyList, aliasList] = await Promise.all([
    Faculty.findAll({
      attributes: ['id', 'name', 'department_id', 'active', 'regular_visiting'],
      raw: true,
    }),
    PlanFacultyAlias.findAll({
      attributes: ['alias_norm', 'faculty_id'],
      raw: true,
    }),
  ]);

  return createFacultyLinker(facultyList, aliasList);
}

module.exports = {
  createFacultyLinker,
  buildFacultyIndex,
};
