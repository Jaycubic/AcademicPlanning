// server/service/planning/ownership/entityResolver.js
'use strict';

const { normName, canonicalNorm } = require('./nameNorm');

/**
 * Builds faculty-based bridge maps from faculty records.
 * Provides fallback linking:
 * - area_id -> most frequent department_id and school_id
 * - department_id -> most frequent school_id
 * - school_id -> most frequent department_id
 *
 * @param {Array<object>} facultyList - Faculty records { id, school_id, department_id, area_id }
 * @returns {object} { deptByAreaFromFaculty, schoolByDeptFromFaculty, schoolByAreaFromFaculty, deptBySchoolFromFaculty }
 */
function buildFacultyBridges(facultyList = []) {
  const areaToDeptCounts = new Map();
  const areaToSchoolCounts = new Map();
  const deptToSchoolCounts = new Map();
  const schoolToDeptCounts = new Map();

  for (const f of facultyList) {
    if (!f) continue;
    const aId = f.area_id ? Number(f.area_id) : null;
    const dId = f.department_id ? Number(f.department_id) : null;
    const sId = f.school_id ? Number(f.school_id) : null;

    if (aId && dId) {
      if (!areaToDeptCounts.has(aId)) areaToDeptCounts.set(aId, new Map());
      const m = areaToDeptCounts.get(aId);
      m.set(dId, (m.get(dId) || 0) + 1);
    }

    if (aId && sId) {
      if (!areaToSchoolCounts.has(aId)) areaToSchoolCounts.set(aId, new Map());
      const m = areaToSchoolCounts.get(aId);
      m.set(sId, (m.get(sId) || 0) + 1);
    }

    if (dId && sId) {
      if (!deptToSchoolCounts.has(dId)) deptToSchoolCounts.set(dId, new Map());
      const m = deptToSchoolCounts.get(dId);
      m.set(sId, (m.get(sId) || 0) + 1);

      if (!schoolToDeptCounts.has(sId)) schoolToDeptCounts.set(sId, new Map());
      const sm = schoolToDeptCounts.get(sId);
      sm.set(dId, (sm.get(dId) || 0) + 1);
    }
  }

  const pickMajority = (nestedMap) => {
    const result = new Map();
    for (const [key, counts] of nestedMap.entries()) {
      let maxCount = -1;
      let bestVal = null;
      for (const [val, count] of counts.entries()) {
        if (count > maxCount) {
          maxCount = count;
          bestVal = val;
        }
      }
      if (bestVal != null) result.set(key, bestVal);
    }
    return result;
  };

  return {
    deptByAreaFromFaculty: pickMajority(areaToDeptCounts),
    schoolByDeptFromFaculty: pickMajority(deptToSchoolCounts),
    schoolByAreaFromFaculty: pickMajority(areaToSchoolCounts),
    deptBySchoolFromFaculty: pickMajority(schoolToDeptCounts),
  };
}

/**
 * Builds comprehensive entity lookups supporting direct, normalized, and canonical resolution.
 *
 * @param {object} params
 * @param {Array} [params.departments]
 * @param {Array} [params.schools]
 * @param {Array} [params.areas]
 * @param {Array} [params.faculty]
 * @param {Array} [params.aliases]
 * @returns {object}
 */
function buildEnhancedLookups({
  departments = [],
  schools = [],
  areas = [],
  faculty = [],
  aliases = [],
} = {}) {
  const deptById = new Map();
  const deptByName = new Map();
  const deptByCanonical = new Map();
  const deptsBySchoolId = new Map();

  for (const d of departments) {
    if (!d) continue;
    deptById.set(d.id, d);
    const raw = String(d.description || d.name || '').trim();
    if (raw) {
      const lower = raw.toLowerCase();
      if (!deptByName.has(lower)) deptByName.set(lower, d);
      const norm = normName(raw);
      if (norm && !deptByName.has(norm)) deptByName.set(norm, d);
      const canon = canonicalNorm(raw);
      if (canon && !deptByCanonical.has(canon)) deptByCanonical.set(canon, d);
    }

    if (d.school_id != null) {
      const sId = Number(d.school_id);
      if (!deptsBySchoolId.has(sId)) deptsBySchoolId.set(sId, []);
      deptsBySchoolId.get(sId).push(d);
    }
  }

  const schoolById = new Map();
  const schoolByName = new Map();
  const schoolByCanonical = new Map();
  const schoolByCode = new Map();

  for (const s of schools) {
    if (!s) continue;
    schoolById.set(s.id, s);
    const raw = String(s.description || s.name || '').trim();
    if (raw) {
      const lower = raw.toLowerCase();
      if (!schoolByName.has(lower)) schoolByName.set(lower, s);
      const norm = normName(raw);
      if (norm && !schoolByName.has(norm)) schoolByName.set(norm, s);
      const canon = canonicalNorm(raw);
      if (canon && !schoolByCanonical.has(canon)) schoolByCanonical.set(canon, s);
    }
    if (s.code) {
      const codeKey = String(s.code).trim().toUpperCase();
      schoolByCode.set(codeKey, s);
    }
  }

  const areaById = new Map();
  const areaByName = new Map();
  const areaByCanonical = new Map();
  const areasByDeptId = new Map();

  for (const a of areas) {
    if (!a) continue;
    areaById.set(a.id, a);
    const raw = String(a.name || a.description || '').trim();
    if (raw) {
      const lower = raw.toLowerCase();
      if (!areaByName.has(lower)) areaByName.set(lower, a);
      const norm = normName(raw);
      if (norm && !areaByName.has(norm)) areaByName.set(norm, a);
      const canon = canonicalNorm(raw);
      if (canon && !areaByCanonical.has(canon)) areaByCanonical.set(canon, a);
    }

    if (a.department_id != null) {
      const dId = Number(a.department_id);
      if (!areasByDeptId.has(dId)) areasByDeptId.set(dId, []);
      areasByDeptId.get(dId).push(a);
    }
  }

  const deptAliases = new Map();
  const areaAliases = new Map();
  const schoolAliases = new Map();

  for (const al of aliases) {
    if (!al) continue;
    const kind = String(al.kind || '').toUpperCase();
    const aliasNorm = al.alias_norm ? normName(al.alias_norm) : normName(al.raw_example);
    const aliasCanon = al.alias_norm ? canonicalNorm(al.alias_norm) : canonicalNorm(al.raw_example);

    if (kind === 'DEPARTMENT') {
      if (aliasNorm) deptAliases.set(aliasNorm, al.target_id);
      if (aliasCanon) deptAliases.set(aliasCanon, al.target_id);
    } else if (kind === 'AREA') {
      if (aliasNorm) areaAliases.set(aliasNorm, al.target_id);
      if (aliasCanon) areaAliases.set(aliasCanon, al.target_id);
    } else if (kind === 'SCHOOL') {
      if (aliasNorm) schoolAliases.set(aliasNorm, al.target_id);
      if (aliasCanon) schoolAliases.set(aliasCanon, al.target_id);
    }
  }

  const bridges = buildFacultyBridges(faculty);

  return {
    departments,
    schools,
    areas,
    faculty,
    deptById,
    deptByName,
    deptByCanonical,
    deptsBySchoolId,
    schoolById,
    schoolByName,
    schoolByCanonical,
    schoolByCode,
    schoolAliases,
    areaById,
    areaByName,
    areaByCanonical,
    areasByDeptId,
    deptAliases,
    areaAliases,
    ...bridges,
  };
}

/**
 * Resolves an organizational unit across Department, School, and Area entities
 * using robust canonical matching, cross-entity detection, and faculty fallbacks.
 *
 * @param {object} params
 * @param {string} [params.departmentText] - Raw department text from Annexure
 * @param {string} [params.areaText] - Raw area text from Annexure
 * @param {object} params.lookups - Preloaded entity dictionaries
 * @returns {{
 *   department_id: number|null,
 *   department: string|null,
 *   school_id: number|null,
 *   school: string|null,
 *   area_id: number|null,
 *   area: string|null,
 *   valid: boolean,
 *   source: string,
 *   reason: string|null
 * }}
 */
function resolveAnnexureOrg({ departmentText = '', areaText = '', lookups = {} } = {}) {
  const deptStr = String(departmentText || '').trim();
  const areaStr = String(areaText || '').trim();

  const normDept = normName(deptStr);
  const canonDept = canonicalNorm(deptStr);
  const normArea = normName(areaStr);
  const canonArea = canonicalNorm(areaStr);

  let department = null;
  let departmentId = null;
  let school = null;
  let schoolId = null;
  let areaRecord = null;
  let areaId = null;

  // Helper matching functions
  const matchDept = (str, norm, canon) => {
    if (!str && !norm && !canon) return null;
    if (lookups.deptAliases) {
      const aliasId = (norm && lookups.deptAliases.get(norm)) || (canon && lookups.deptAliases.get(canon));
      if (aliasId && lookups.deptById && lookups.deptById.has(aliasId)) {
        return lookups.deptById.get(aliasId);
      }
    }
    if (lookups.deptByName) {
      if (norm && lookups.deptByName.has(norm)) return lookups.deptByName.get(norm);
      if (str && lookups.deptByName.has(str.toLowerCase())) return lookups.deptByName.get(str.toLowerCase());
    }
    if (lookups.deptByCanonical && canon && lookups.deptByCanonical.has(canon)) {
      return lookups.deptByCanonical.get(canon);
    }
    return null;
  };

  const matchSchool = (str, norm, canon) => {
    if (!str && !norm && !canon) return null;
    if (lookups.schoolAliases) {
      const aliasId = (norm && lookups.schoolAliases.get(norm)) || (canon && lookups.schoolAliases.get(canon));
      if (aliasId && lookups.schoolById && lookups.schoolById.has(aliasId)) {
        return lookups.schoolById.get(aliasId);
      }
    }
    if (lookups.schoolByName) {
      if (norm && lookups.schoolByName.has(norm)) return lookups.schoolByName.get(norm);
      if (str && lookups.schoolByName.has(str.toLowerCase())) return lookups.schoolByName.get(str.toLowerCase());
    }
    if (lookups.schoolByCanonical && canon && lookups.schoolByCanonical.has(canon)) {
      return lookups.schoolByCanonical.get(canon);
    }
    if (lookups.schoolByCode && str) {
      const codeKey = str.toUpperCase();
      if (lookups.schoolByCode.has(codeKey)) return lookups.schoolByCode.get(codeKey);
    }
    return null;
  };

  const matchArea = (str, norm, canon) => {
    if (!str && !norm && !canon) return null;
    if (lookups.areaAliases) {
      const aliasId = (norm && lookups.areaAliases.get(norm)) || (canon && lookups.areaAliases.get(canon));
      if (aliasId && lookups.areaById && lookups.areaById.has(aliasId)) {
        return lookups.areaById.get(aliasId);
      }
    }
    if (lookups.areaByName) {
      if (norm && lookups.areaByName.has(norm)) return lookups.areaByName.get(norm);
      if (str && lookups.areaByName.has(str.toLowerCase())) return lookups.areaByName.get(str.toLowerCase());
    }
    if (lookups.areaByCanonical && canon && lookups.areaByCanonical.has(canon)) {
      return lookups.areaByCanonical.get(canon);
    }
    return null;
  };

  // 1. Try resolving departmentText as Department
  department = matchDept(deptStr, normDept, canonDept);
  if (department) {
    departmentId = department.id;
    if (department.school_id != null) {
      schoolId = department.school_id;
    }
  }

  // 2. Try resolving areaText as Area
  areaRecord = matchArea(areaStr, normArea, canonArea);
  if (areaRecord) {
    areaId = areaRecord.id;
    if (!departmentId && areaRecord.department_id != null) {
      departmentId = areaRecord.department_id;
      if (lookups.deptById && lookups.deptById.has(departmentId)) {
        department = lookups.deptById.get(departmentId);
        if (!schoolId && department.school_id != null) {
          schoolId = department.school_id;
        }
      }
    }
  }

  // 3. What if departmentText was actually a SCHOOL? (e.g. "Computer and Data Sciences")
  if (!departmentId || !schoolId) {
    const matchedSchool = matchSchool(deptStr, normDept, canonDept);
    if (matchedSchool) {
      school = matchedSchool;
      schoolId = matchedSchool.id;

      // Try finding department under this school:
      if (!departmentId) {
        // a) Did areaText match a Department under this school?
        const areaDeptMatch = matchDept(areaStr, normArea, canonArea);
        if (areaDeptMatch && (areaDeptMatch.school_id == null || areaDeptMatch.school_id === schoolId)) {
          department = areaDeptMatch;
          departmentId = areaDeptMatch.id;
        }

        // b) Or did areaRecord have a department in this school?
        if (!departmentId && areaRecord && areaRecord.department_id != null) {
          const d = lookups.deptById?.get(areaRecord.department_id);
          if (d && (d.school_id == null || d.school_id === schoolId)) {
            department = d;
            departmentId = d.id;
          }
        }

        // c) If school has departments:
        if (!departmentId && lookups.deptsBySchoolId && lookups.deptsBySchoolId.has(schoolId)) {
          const schoolDepts = lookups.deptsBySchoolId.get(schoolId);
          if (schoolDepts.length === 1) {
            department = schoolDepts[0];
            departmentId = department.id;
          } else {
            // Check if any dept in this school shares the canonical name with departmentText or areaText
            const nameMatch = schoolDepts.find(d =>
              canonicalNorm(d.description) === canonDept ||
              (canonArea && canonicalNorm(d.description) === canonArea)
            );
            if (nameMatch) {
              department = nameMatch;
              departmentId = nameMatch.id;
            } else if (lookups.deptBySchoolFromFaculty && lookups.deptBySchoolFromFaculty.has(schoolId)) {
              const fDeptId = lookups.deptBySchoolFromFaculty.get(schoolId);
              department = lookups.deptById?.get(fDeptId) || null;
              if (department) departmentId = department.id;
            } else if (schoolDepts.length > 0) {
              department = schoolDepts[0];
              departmentId = department.id;
            }
          }
        }
      }
    }
  }

  // 4. What if departmentText was actually an AREA? (e.g. swapped columns)
  if (!departmentId && !areaId) {
    const deptAsArea = matchArea(deptStr, normDept, canonDept);
    if (deptAsArea) {
      areaRecord = deptAsArea;
      areaId = deptAsArea.id;
      if (deptAsArea.department_id != null) {
        departmentId = deptAsArea.department_id;
        if (lookups.deptById && lookups.deptById.has(departmentId)) {
          department = lookups.deptById.get(departmentId);
          if (!schoolId && department.school_id != null) {
            schoolId = department.school_id;
          }
        }
      }
    }
  }

  // 5. What if areaText was actually a DEPARTMENT? (e.g. swapped columns)
  if (!departmentId) {
    const areaAsDept = matchDept(areaStr, normArea, canonArea);
    if (areaAsDept) {
      department = areaAsDept;
      departmentId = areaAsDept.id;
      if (!schoolId && areaAsDept.school_id != null) {
        schoolId = areaAsDept.school_id;
      }
    }
  }

  // 6. What if areaText was actually a SCHOOL?
  if (!schoolId) {
    const areaAsSchool = matchSchool(areaStr, normArea, canonArea);
    if (areaAsSchool) {
      school = areaAsSchool;
      schoolId = areaAsSchool.id;
    }
  }

  // 7. Bridge missing links using Faculty
  if (!departmentId && areaId && lookups.deptByAreaFromFaculty && lookups.deptByAreaFromFaculty.has(areaId)) {
    const fDeptId = lookups.deptByAreaFromFaculty.get(areaId);
    if (lookups.deptById && lookups.deptById.has(fDeptId)) {
      department = lookups.deptById.get(fDeptId);
      departmentId = department.id;
      if (!schoolId && department.school_id != null) schoolId = department.school_id;
    }
  }

  if (!schoolId && departmentId && lookups.schoolByDeptFromFaculty && lookups.schoolByDeptFromFaculty.has(departmentId)) {
    schoolId = lookups.schoolByDeptFromFaculty.get(departmentId);
  }

  if (!schoolId && areaId && lookups.schoolByAreaFromFaculty && lookups.schoolByAreaFromFaculty.has(areaId)) {
    schoolId = lookups.schoolByAreaFromFaculty.get(areaId);
  }

  // 8. Resolve final school description if schoolId is known
  if (!school && schoolId && lookups.schoolById && lookups.schoolById.has(schoolId)) {
    school = lookups.schoolById.get(schoolId);
  }

  const valid = Boolean(departmentId && schoolId);
  let reason = null;
  if (!valid) {
    if (departmentId && !schoolId) {
      reason = 'DEPARTMENT_HAS_NO_SCHOOL';
    } else {
      reason = 'UNKNOWN_DEPARTMENT_TEXT';
    }
  }

  return {
    department_id: departmentId,
    department: department ? (department.description || department.name) : (deptStr || null),
    school_id: schoolId,
    school: school ? (school.description || school.name) : null,
    area_id: areaId,
    area: areaRecord ? (areaRecord.name || areaRecord.description) : (areaStr || null),
    valid,
    source: valid ? 'ANNEXURE' : 'UNRESOLVED',
    reason,
  };
}

module.exports = {
  buildFacultyBridges,
  buildEnhancedLookups,
  resolveAnnexureOrg,
};
