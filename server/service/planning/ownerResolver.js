// server/service/planning/ownerResolver.js
'use strict';

/**
 * Resolves course owner (area, department, school, FK IDs) using a prioritized fallback chain:
 * 1. plan_course_owner table (OWNER_TABLE)
 * 2. Prior cycle offering snapshot (PRIOR_PLAN)
 * 3. Annexure department/area mode hint (ANNEXURE)
 * 4. Unresolved fallback
 *
 * @param {object} params
 * @param {string} params.courseCode
 * @param {Map<string, object>} [params.ownersMap] - Map of course_code (uppercase) -> PlanCourseOwner
 * @param {Map<string, object>} [params.priorOfferingsMap] - Map of course_code -> PlanOffering
 * @param {{ department?: string, area?: string }} [params.annexureHint] - Mode department and area from annexure
 * @param {object} params.lookups - Preloaded entity dictionaries
 * @param {Map<string, object>} params.lookups.deptByName - lower(trim(description)) -> { id, school_id, description }
 * @param {Map<number, object>} [params.lookups.schoolById] - id -> { id, description }
 * @param {Map<string, object>} [params.lookups.schoolByName] - lower(trim(description)) -> { id, description }
 * @param {Map<string, object>} [params.lookups.areaByName] - lower(trim(name)) -> { id, department_id, name }
 * @returns {{ area: string|null, department: string|null, school: string|null, department_id: number|null, school_id: number|null, source: string, unresolved: boolean }}
 */
function resolveOwner({ courseCode, ownersMap, priorOfferingsMap, annexureHint, lookups = {} }) {
  const code = String(courseCode || '').trim().toUpperCase();

  // 1. Owner table
  if (ownersMap && ownersMap.has(code)) {
    const owner = ownersMap.get(code);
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
      source: 'OWNER_TABLE',
      unresolved: !deptId || !schoolId,
    };
  }

  // 2. Prior cycle offering
  if (priorOfferingsMap && priorOfferingsMap.has(code)) {
    const prior = priorOfferingsMap.get(code);
    return {
      area: prior.area || null,
      department: prior.department || null,
      school: prior.school || null,
      department_id: prior.department_id || null,
      school_id: prior.school_id || null,
      source: 'PRIOR_PLAN',
      unresolved: !prior.department_id || !prior.school_id,
    };
  }

  // 3. Annexure hint
  if (annexureHint && (annexureHint.department || annexureHint.area)) {
    const deptStr = (annexureHint.department || '').trim();
    const areaStr = (annexureHint.area || '').trim();

    let deptId = null;
    let schoolId = null;
    let schoolDesc = null;

    if (deptStr && lookups.deptByName) {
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
      area: areaStr || null,
      department: deptStr || null,
      school: schoolDesc || null,
      department_id: deptId,
      school_id: schoolId,
      source: 'ANNEXURE',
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
    source: 'UNRESOLVED',
    unresolved: true,
  };
}

module.exports = {
  resolveOwner,
};
