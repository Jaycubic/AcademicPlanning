// server/service/planning/ownership/ownerDeriver.js
'use strict';

const { normName } = require('./nameNorm');

/**
 * Extract alphabetical prefix from course code (e.g. "CSE101" -> "CSE").
 * @param {string} code
 * @returns {string}
 */
function extractPrefix(code) {
  if (!code) return '';
  const match = /^[A-Za-z]+/.exec(String(code).trim());
  return match ? match[0].toUpperCase() : '';
}

/**
 * Compare two academic year strings to find the newest.
 * Supports formats like "2026-27", "2026-2027", "2026".
 * @param {string} a
 * @param {string} b
 * @returns {number} positive if b is newer, negative if a is newer
 */
function compareAcademicYears(a, b) {
  const parseYear = (s) => {
    if (!s) return 0;
    const m = /^(\d{4})/.exec(String(s).trim());
    return m ? parseInt(m[1], 10) : 0;
  };
  const yA = parseYear(a);
  const yB = parseYear(b);
  if (yA !== yB) return yB - yA; // descending
  return String(b).localeCompare(String(a));
}

/**
 * Index master entities and aliases into fast lookup structures.
 * Alias wins over direct match.
 *
 * @param {Object} masters
 * @param {Array} [masters.departments]
 * @param {Array} [masters.schools]
 * @param {Array} [masters.areas]
 * @param {Array} [masters.aliases]
 * @param {Array|Map} [masters.overrides]
 * @returns {Object}
 */
function buildMasterLookups(masters = {}) {
  const deptById = new Map();
  const deptByName = new Map();
  const schoolById = new Map();
  const areaById = new Map();
  const areaByName = new Map();
  const deptAliases = new Map();
  const areaAliases = new Map();
  const overridesMap = new Map();

  for (const d of (masters.departments || [])) {
    deptById.set(d.id, d);
    const n = normName(d.description || d.name);
    if (n && !deptByName.has(n)) {
      deptByName.set(n, d);
    }
  }

  for (const s of (masters.schools || [])) {
    schoolById.set(s.id, s);
  }

  for (const a of (masters.areas || [])) {
    areaById.set(a.id, a);
    const n = normName(a.name || a.description);
    if (n && !areaByName.has(n)) {
      areaByName.set(n, a);
    }
  }

  for (const al of (masters.aliases || [])) {
    const kind = String(al.kind || '').toUpperCase();
    const aliasNorm = al.alias_norm ? normName(al.alias_norm) : normName(al.raw_example);
    if (!aliasNorm) continue;
    if (kind === 'DEPARTMENT') {
      deptAliases.set(aliasNorm, al.target_id);
    } else if (kind === 'AREA') {
      areaAliases.set(aliasNorm, al.target_id);
    }
  }

  if (masters.overrides) {
    if (masters.overrides instanceof Map) {
      for (const [code, ov] of masters.overrides.entries()) {
        overridesMap.set(String(code).toUpperCase(), ov);
      }
    } else if (Array.isArray(masters.overrides)) {
      for (const ov of masters.overrides) {
        if (ov && ov.course_code) {
          overridesMap.set(String(ov.course_code).toUpperCase(), ov);
        }
      }
    }
  }

  return {
    deptById,
    deptByName,
    schoolById,
    areaById,
    areaByName,
    deptAliases,
    areaAliases,
    overridesMap,
  };
}

/**
 * Resolve a candidate's (department_text, area_text) to master entities.
 *
 * Rules:
 *   1. department_id = alias/direct match on department text;
 *      ELSE the department_id of the matched area (areaByName);
 *      ELSE null.
 *   2. school_id = department.school_id; school = school description.
 *   3. area_id = alias/direct match on area text (nullable; area text kept even if unmatched).
 *   4. Candidate is valid iff department_id and school_id are both set.
 */
function resolveCandidate(cand, lookups) {
  const {
    deptById,
    deptByName,
    schoolById,
    areaById,
    areaByName,
    deptAliases,
    areaAliases,
  } = lookups;

  const normDept = normName(cand.department_text);
  const normAr = normName(cand.area_text);

  let department = null;
  let department_id = null;

  // 1. Alias check on department
  if (normDept && deptAliases.has(normDept)) {
    const targetId = deptAliases.get(normDept);
    if (deptById.has(targetId)) {
      department = deptById.get(targetId);
      department_id = department.id;
    }
  }

  // 2. Direct name match on department
  if (!department && normDept && deptByName.has(normDept)) {
    department = deptByName.get(normDept);
    department_id = department.id;
  }

  // 3. Fallback: derive department from matched area
  let areaRecord = null;
  let area_id = null;

  if (normAr && areaAliases.has(normAr)) {
    const targetAreaId = areaAliases.get(normAr);
    if (areaById.has(targetAreaId)) {
      areaRecord = areaById.get(targetAreaId);
      area_id = areaRecord.id;
    }
  }

  if (!areaRecord && normAr && areaByName.has(normAr)) {
    areaRecord = areaByName.get(normAr);
    area_id = areaRecord.id;
  }

  if (!department && areaRecord && areaRecord.department_id) {
    if (deptById.has(areaRecord.department_id)) {
      department = deptById.get(areaRecord.department_id);
      department_id = department.id;
    }
  }

  let school_id = null;
  let school = null;
  if (department && department.school_id != null) {
    school_id = department.school_id;
    const sRecord = schoolById.get(school_id);
    school = sRecord ? (sRecord.description || sRecord.name) : null;
  }

  const valid = (department_id != null && school_id != null);
  let invalid_reason = null;
  if (!valid) {
    if (department_id != null && school_id == null) {
      invalid_reason = 'DEPARTMENT_HAS_NO_SCHOOL';
    } else {
      invalid_reason = 'UNKNOWN_DEPARTMENT_TEXT';
    }
  }

  return {
    department_id,
    department: department ? (department.description || department.name) : null,
    department_text: cand.department_text,
    area_id,
    area: areaRecord ? (areaRecord.name || areaRecord.description) : cand.area_text,
    area_text: cand.area_text,
    school_id,
    school,
    rows: cand.rows,
    batches: Array.from(cand.batches).sort(),
    valid,
    invalid_reason,
  };
}

/**
 * Derives course ownership from Annexure rows and master tables.
 *
 * @param {Array<Object>} annexureRows - Rows from app.annexure
 * @param {Object} masters - { departments, schools, areas, aliases, overrides }
 * @param {Object} [options]
 * @param {string} [options.prefer_ay] - The cycle's academic year (e.g. "2027-28")
 * @param {Array|Map} [options.overrides] - Optional overrides passed directly
 * @returns {Map<string, Object>} Map from course_code to OwnerResult
 */
function deriveAll(annexureRows = [], masters = {}, options = {}) {
  const prefer_ay = options.prefer_ay || null;
  const lookups = buildMasterLookups({
    ...masters,
    overrides: options.overrides || masters.overrides,
  });

  // Group annexure rows by course_code
  const rowsByCode = new Map();
  for (const row of annexureRows) {
    if (!row || !row.course_code) continue;
    const code = String(row.course_code).trim().toUpperCase();
    if (!rowsByCode.has(code)) {
      rowsByCode.set(code, []);
    }
    rowsByCode.get(code).push(row);
  }

  // Include any course codes present in overrides even if not in annexure
  for (const code of lookups.overridesMap.keys()) {
    if (!rowsByCode.has(code)) {
      rowsByCode.set(code, []);
    }
  }

  // First pass: group by code, select AY, build candidates, resolve candidates
  const intermediateResults = new Map();
  // prefixTable: prefix -> Map(dept_id -> Set(course_code))
  const prefixTable = new Map();

  for (const [code, rows] of rowsByCode.entries()) {
    let codeRows = [];
    let owner_from_ay = null;

    if (rows.length > 0) {
      if (prefer_ay) {
        codeRows = rows.filter(r => String(r.academic_year || '').trim() === prefer_ay);
        if (codeRows.length > 0) {
          owner_from_ay = prefer_ay;
        }
      }

      if (codeRows.length === 0) {
        // Find most recent AY
        const distinctAys = Array.from(new Set(rows.map(r => String(r.academic_year || '').trim()))).filter(Boolean);
        distinctAys.sort(compareAcademicYears);
        if (distinctAys.length > 0) {
          const newestAY = distinctAys[0];
          codeRows = rows.filter(r => String(r.academic_year || '').trim() === newestAY);
          owner_from_ay = newestAY;
        }
      }
    }

    // Group rows into candidates by (normName(department), normName(area))
    const candGroup = new Map();
    for (const r of codeRows) {
      const dText = (r.department || '').trim();
      const aText = (r.area || '').trim();
      const key = `${normName(dText)}|||${normName(aText)}`;
      if (!candGroup.has(key)) {
        candGroup.set(key, {
          department_text: dText,
          area_text: aText,
          rows: 0,
          batches: new Set(),
        });
      }
      const entry = candGroup.get(key);
      const rowCount = parseInt(r.rows || r.count || 1, 10) || 1;
      entry.rows += rowCount;
      if (r.batch) entry.batches.add(String(r.batch).trim());
    }

    // Resolve candidates
    const rawCandidates = Array.from(candGroup.values());
    const candidates = rawCandidates.map(c => resolveCandidate(c, lookups));
    const validCandidates = candidates.filter(c => c.valid);

    const baseResult = {
      course_code: code,
      department_id: null,
      department: null,
      school_id: null,
      school: null,
      area_id: null,
      area: null,
      method: null,
      confidence: null,
      ambiguous: false,
      unresolved: false,
      reason: null,
      candidates,
      flags: (owner_from_ay && owner_from_ay !== prefer_ay) ? { owner_from_ay } : {},
    };

    if (validCandidates.length === 0) {
      baseResult.unresolved = true;
      if (codeRows.length === 0) {
        baseResult.reason = 'NO_ANNEXURE_ROWS';
      } else if (candidates.some(c => c.invalid_reason === 'DEPARTMENT_HAS_NO_SCHOOL')) {
        baseResult.reason = 'DEPARTMENT_HAS_NO_SCHOOL';
      } else {
        baseResult.reason = 'UNKNOWN_DEPARTMENT_TEXT';
      }
      intermediateResults.set(code, { state: 'DONE', result: baseResult });
    } else if (validCandidates.length === 1) {
      const winner = validCandidates[0];
      baseResult.department_id = winner.department_id;
      baseResult.department = winner.department;
      baseResult.school_id = winner.school_id;
      baseResult.school = winner.school;
      baseResult.area_id = winner.area_id;
      baseResult.area = winner.area;
      baseResult.method = 'ANNEXURE_UNIQUE';
      baseResult.confidence = 'HIGH';
      baseResult.ambiguous = false;
      baseResult.unresolved = false;

      // Register for prefixTable
      const prefix = extractPrefix(code);
      if (prefix && winner.department_id) {
        if (!prefixTable.has(prefix)) prefixTable.set(prefix, new Map());
        const deptMap = prefixTable.get(prefix);
        if (!deptMap.has(winner.department_id)) deptMap.set(winner.department_id, new Set());
        deptMap.get(winner.department_id).add(code);
      }

      intermediateResults.set(code, { state: 'DONE', result: baseResult });
    } else {
      // > 1 valid candidate
      const distinctDepts = new Set(validCandidates.map(c => c.department_id));
      if (distinctDepts.size === 1) {
        // Same department, different areas: choose candidate with most rows
        validCandidates.sort((a, b) => {
          if (b.rows !== a.rows) return b.rows - a.rows;
          return (a.area_id || 0) - (b.area_id || 0);
        });
        const winner = validCandidates[0];
        baseResult.department_id = winner.department_id;
        baseResult.department = winner.department;
        baseResult.school_id = winner.school_id;
        baseResult.school = winner.school;
        baseResult.area_id = winner.area_id;
        baseResult.area = winner.area;
        baseResult.method = 'ANNEXURE_UNIQUE';
        baseResult.confidence = 'HIGH';
        baseResult.ambiguous = false;
        baseResult.unresolved = false;

        // Register for prefixTable
        const prefix = extractPrefix(code);
        if (prefix && winner.department_id) {
          if (!prefixTable.has(prefix)) prefixTable.set(prefix, new Map());
          const deptMap = prefixTable.get(prefix);
          if (!deptMap.has(winner.department_id)) deptMap.set(winner.department_id, new Set());
          deptMap.get(winner.department_id).add(code);
        }

        intermediateResults.set(code, { state: 'DONE', result: baseResult });
      } else {
        // Multiple departments: wait for Pass 2 prefix rule
        intermediateResults.set(code, {
          state: 'PENDING_PREFIX',
          result: baseResult,
          validCandidates,
        });
      }
    }
  }

  // Second pass: resolve multi-department codes using prefix rule
  const finalResults = new Map();

  for (const [code, item] of intermediateResults.entries()) {
    let result = item.result;

    if (item.state === 'PENDING_PREFIX') {
      const validCandidates = item.validCandidates;
      const prefix = extractPrefix(code);
      let prefixWinnerDeptId = null;

      if (prefix && prefixTable.has(prefix)) {
        const deptMap = prefixTable.get(prefix);
        let totalUniqueCodes = 0;
        let topDeptId = null;
        let maxUniqueCount = 0;

        for (const [deptId, codeSet] of deptMap.entries()) {
          totalUniqueCodes += codeSet.size;
          if (codeSet.size > maxUniqueCount) {
            maxUniqueCount = codeSet.size;
            topDeptId = deptId;
          }
        }

        const candidateDeptIds = new Set(validCandidates.map(c => c.department_id));
        if (
          topDeptId != null &&
          maxUniqueCount >= 3 &&
          (maxUniqueCount / totalUniqueCodes) >= 0.8 &&
          candidateDeptIds.has(Number(topDeptId))
        ) {
          prefixWinnerDeptId = Number(topDeptId);
        }
      }

      if (prefixWinnerDeptId != null) {
        // Prefix rule selected this department
        const matchingCandidates = validCandidates.filter(c => c.department_id === prefixWinnerDeptId);
        matchingCandidates.sort((a, b) => {
          if (b.rows !== a.rows) return b.rows - a.rows;
          return (a.area_id || 0) - (b.area_id || 0);
        });
        const winner = matchingCandidates[0];
        result.department_id = winner.department_id;
        result.department = winner.department;
        result.school_id = winner.school_id;
        result.school = winner.school;
        result.area_id = winner.area_id;
        result.area = winner.area;
        result.method = 'ANNEXURE_PREFIX';
        result.confidence = 'MEDIUM';
        result.ambiguous = false;
        result.unresolved = false;
      } else {
        // Annexure majority rule: candidate with most rows
        // Tie breaker: lowest department_id, deterministic
        validCandidates.sort((a, b) => {
          if (b.rows !== a.rows) return b.rows - a.rows;
          if (a.department_id !== b.department_id) return a.department_id - b.department_id;
          return (a.area_id || 0) - (b.area_id || 0);
        });
        const winner = validCandidates[0];
        result.department_id = winner.department_id;
        result.department = winner.department;
        result.school_id = winner.school_id;
        result.school = winner.school;
        result.area_id = winner.area_id;
        result.area = winner.area;
        result.method = 'ANNEXURE_MAJORITY';
        result.confidence = 'LOW';
        result.ambiguous = true;
        result.unresolved = false;
      }
    }

    // Step 4.4 #1: Manual override overlay (MANUAL beats everything; XLSX ignored)
    const ov = lookups.overridesMap.get(code);
    if (ov && String(ov.source || '').toUpperCase() === 'MANUAL') {
      const dept = ov.department_id ? lookups.deptById.get(ov.department_id) : null;
      const schoolId = ov.school_id || (dept ? dept.school_id : null);
      const school = ov.school || (schoolId ? lookups.schoolById.get(schoolId)?.description : null);
      const area = ov.area || (ov.area_id ? lookups.areaById.get(ov.area_id)?.name : null);

      result = {
        ...result,
        department_id: ov.department_id != null ? ov.department_id : result.department_id,
        department: ov.department || (dept ? (dept.description || dept.name) : result.department),
        school_id: schoolId != null ? schoolId : result.school_id,
        school: school || result.school,
        area_id: ov.area_id != null ? ov.area_id : result.area_id,
        area: area || result.area,
        method: 'MANUAL',
        confidence: 'HIGH',
        ambiguous: false,
        unresolved: false,
        reason: null,
        override: ov,
      };
    }

    finalResults.set(code, result);
  }

  return finalResults;
}

module.exports = {
  normName,
  extractPrefix,
  buildMasterLookups,
  resolveCandidate,
  deriveAll,
};
