// server/service/planning/ownerResolver.js
'use strict';

const { resolveAnnexureOrg } = require('./ownership/entityResolver');

/**
 * Resolves course owner (area, department, school, FK IDs) using the Phase 13 prioritized fallback chain:
 * 1. Manual override (plan_course_owner with source='MANUAL'; source='XLSX' is ignored)
 * 2. Annexure derivation (derivedMap from Annexure)
 * 3. Prior plan (priorOfferingsMap, only when course has no Annexure rows at all)
 * 4. Unresolved fallback
 *
 * @param {object} params
 * @param {string} params.courseCode
 * @param {Map<string, object>} [params.ownersMap] - Map of course_code (uppercase) -> PlanCourseOwner
 * @param {Map<string, object>} [params.derivedMap] - Map of course_code (uppercase) -> OwnerResult from deriveAll
 * @param {Map<string, object>} [params.priorOfferingsMap] - Map of course_code (uppercase) -> PlanOffering
 * @param {{ department?: string, area?: string }} [params.annexureHint] - Mode department/area fallback
 * @param {object} [params.lookups] - Preloaded entity dictionaries
 * @returns {{
 *   area: string|null,
 *   department: string|null,
 *   school: string|null,
 *   department_id: number|null,
 *   school_id: number|null,
 *   area_id: number|null,
 *   source: string,
 *   method: string|null,
 *   confidence: string|null,
 *   ambiguous: boolean,
 *   unresolved: boolean,
 *   reason?: string|null,
 *   candidates?: Array
 * }}
 */
function resolveOwner({
  courseCode,
  ownersMap,
  derivedMap,
  priorOfferingsMap,
  annexureHint,
  lookups = {},
}) {
  const code = String(courseCode || '').trim().toUpperCase();

  // 1. Manual override (source='MANUAL'; source='XLSX' strictly ignored)
  if (ownersMap && ownersMap.has(code)) {
    const owner = ownersMap.get(code);
    const ownerSource = String(owner.source || '').toUpperCase();

    if (ownerSource !== 'XLSX') {
      let deptId = owner.department_id || null;
      let schoolId = owner.school_id || null;

      if (!deptId && owner.department && lookups.deptByName) {
        const d = lookups.deptByName.get(owner.department.trim().toLowerCase());
        if (d) {
          deptId = d.id;
          if (!schoolId && d.school_id) schoolId = d.school_id;
        }
      }

      if (!schoolId && owner.school && lookups.schoolByName) {
        const s = lookups.schoolByName.get(owner.school.trim().toLowerCase());
        if (s) schoolId = s.id;
      }

      return {
        area: owner.area || null,
        department: owner.department || null,
        school: owner.school || null,
        department_id: deptId,
        school_id: schoolId,
        area_id: owner.area_id || null,
        source: owner.source || 'OWNER_TABLE',
        method: 'MANUAL',
        confidence: 'HIGH',
        ambiguous: false,
        unresolved: !deptId || !schoolId,
        reason: (!deptId || !schoolId) ? 'MANUAL_OVERRIDE_INCOMPLETE' : null,
      };
    }
  }

  // 2. Annexure derivation
  if (derivedMap && derivedMap.has(code)) {
    const der = derivedMap.get(code);
    if (!der.unresolved) {
      return {
        area: der.area || null,
        department: der.department || null,
        school: der.school || null,
        department_id: der.department_id || null,
        school_id: der.school_id || null,
        area_id: der.area_id || null,
        source: der.method || 'ANNEXURE',
        method: der.method || 'ANNEXURE_UNIQUE',
        confidence: der.confidence || 'HIGH',
        ambiguous: Boolean(der.ambiguous),
        unresolved: false,
        reason: null,
        candidates: der.candidates || [],
      };
    }
  }

  // 3. Prior cycle offering (only if course has no Annexure rows)
  const der = derivedMap ? derivedMap.get(code) : null;
  const hasNoAnnexureRows = !der || der.reason === 'NO_ANNEXURE_ROWS';

  if (hasNoAnnexureRows && priorOfferingsMap && priorOfferingsMap.has(code)) {
    const prior = priorOfferingsMap.get(code);
    return {
      area: prior.area || null,
      department: prior.department || null,
      school: prior.school || null,
      department_id: prior.department_id || null,
      school_id: prior.school_id || null,
      area_id: prior.area_id || null,
      source: 'PRIOR_PLAN',
      method: 'PRIOR_PLAN',
      confidence: 'MEDIUM',
      ambiguous: false,
      unresolved: !prior.department_id || !prior.school_id,
      reason: (!prior.department_id || !prior.school_id) ? 'PRIOR_PLAN_INCOMPLETE' : null,
    };
  }

  // Fallback: annexureHint if derivedMap was not provided or course was not in derivedMap
  if ((!derivedMap || !derivedMap.has(code) || derivedMap.get(code)?.unresolved) && annexureHint && (annexureHint.department || annexureHint.area)) {
    const deptStr = (annexureHint.department || '').trim();
    const areaStr = (annexureHint.area || '').trim();

    const resolved = resolveAnnexureOrg({
      departmentText: deptStr,
      areaText: areaStr,
      lookups,
    });

    let deptId = resolved.department_id;
    let schoolId = resolved.school_id;
    let schoolDesc = resolved.school;

    // Direct lookup fallback if resolveAnnexureOrg didn't find dept
    if (!deptId && deptStr && lookups.deptByName) {
      const d = lookups.deptByName.get(deptStr.toLowerCase());
      if (d) {
        deptId = d.id;
        schoolId = d.school_id || null;
        if (schoolId && lookups.schoolById) {
          const s = lookups.schoolById.get(schoolId);
          if (s) schoolDesc = s.description;
        }
      }
    }

    return {
      area: resolved.area || areaStr || null,
      department: resolved.department || deptStr || null,
      school: schoolDesc || null,
      department_id: deptId,
      school_id: schoolId,
      area_id: resolved.area_id || null,
      source: 'ANNEXURE',
      method: 'ANNEXURE_UNIQUE',
      confidence: 'HIGH',
      ambiguous: false,
      unresolved: !deptId || !schoolId,
    };
  }

  // 4. Unresolved
  return {
    area: null,
    department: null,
    school: null,
    department_id: null,
    school_id: null,
    area_id: null,
    source: 'UNRESOLVED',
    method: null,
    confidence: null,
    ambiguous: der ? Boolean(der.ambiguous) : false,
    unresolved: true,
    reason: der ? der.reason : 'NO_ANNEXURE_ROWS',
    candidates: der ? (der.candidates || []) : [],
  };
}

module.exports = {
  resolveOwner,
};
