// server/service/planning/generation/ownershipResolver.js
'use strict';

const { resolveOwner } = require('../ownerResolver');

/**
 * Builds a standardized ownership snapshot from resolved owner fields.
 *
 * @param {object} [owner]
 * @returns {{
 *   area: string|null,
 *   department: string|null,
 *   school: string|null,
 *   departmentId: number|null,
 *   schoolId: number|null,
 *   areaId: number|null,
 *   source: string,
 *   method: string|null,
 *   unresolved: boolean
 * }}
 */
function buildOwnerSnapshot(owner = {}) {
  const departmentId = owner?.department_id !== undefined ? owner.department_id : (owner?.departmentId !== undefined ? owner.departmentId : null);
  const schoolId = owner?.school_id !== undefined ? owner.school_id : (owner?.schoolId !== undefined ? owner.schoolId : null);
  const areaId = owner?.area_id !== undefined ? owner.area_id : (owner?.areaId !== undefined ? owner.areaId : null);
  const unresolved = Boolean(owner?.unresolved || !departmentId);

  return {
    area: owner?.area || null,
    department: owner?.department || null,
    school: owner?.school || null,
    departmentId,
    schoolId,
    areaId,
    source: owner?.source || (unresolved ? 'UNRESOLVED' : 'UNKNOWN'),
    method: owner?.method || null,
    unresolved,
  };
}

/**
 * Resolves offering owner following the prioritized fallback chain (§9):
 * 1. MANUAL course owner override (plan_course_owner with source='MANUAL'; source='XLSX' ignored)
 * 2. Annexure department/school/area
 * 3. Prior plan owner snapshot
 * 4. Unresolved fallback
 *
 * @param {object} params
 * @param {object} [params.annexure] - Annexure row or metadata
 * @param {object} [params.manualOwner] - Explicit manual PlanCourseOwner record
 * @param {object} [params.priorOwner] - Prior cycle offering owner
 * @param {object} [params.lookups] - Preloaded dictionaries { deptByName, schoolById, schoolByName, areaByName }
 * @returns {object} Owner snapshot
 */
function resolveOfferingOwner({ annexure, manualOwner, priorOwner, lookups = {} } = {}) {
  // 1. MANUAL override (source !== 'XLSX')
  if (manualOwner && String(manualOwner.source || '').toUpperCase() !== 'XLSX') {
    let deptId = manualOwner.department_id || null;
    let schoolId = manualOwner.school_id || null;

    if (!deptId && manualOwner.department && lookups.deptByName) {
      const d = lookups.deptByName.get(manualOwner.department.trim().toLowerCase());
      if (d) {
        deptId = d.id;
        if (!schoolId && d.school_id) schoolId = d.school_id;
      }
    }

    if (!schoolId && manualOwner.school && lookups.schoolByName) {
      const s = lookups.schoolByName.get(manualOwner.school.trim().toLowerCase());
      if (s) schoolId = s.id;
    }

    return buildOwnerSnapshot({
      area: manualOwner.area || null,
      department: manualOwner.department || null,
      school: manualOwner.school || null,
      department_id: deptId,
      school_id: schoolId,
      area_id: manualOwner.area_id || null,
      source: manualOwner.source || 'MANUAL',
      method: 'MANUAL',
      unresolved: !deptId,
    });
  }

  // 2. Annexure
  if (annexure && (annexure.department || annexure.ann_department)) {
    const deptName = String(annexure.department || annexure.ann_department || '').trim();
    const areaName = String(annexure.area || annexure.ann_area || '').trim();
    let deptId = annexure.department_id || null;
    let schoolId = annexure.school_id || null;
    let schoolName = annexure.school || null;
    let areaId = annexure.area_id || null;

    if (!deptId && deptName && lookups.deptByName) {
      const d = lookups.deptByName.get(deptName.toLowerCase());
      if (d) {
        deptId = d.id;
        if (!schoolId && d.school_id) schoolId = d.school_id;
      }
    }

    if (!schoolName && schoolId && lookups.schoolById) {
      const s = lookups.schoolById.get(schoolId);
      if (s) schoolName = s.description;
    }

    if (!areaId && areaName && lookups.areaByName) {
      const a = lookups.areaByName.get(areaName.toLowerCase());
      if (a) areaId = a.id;
    }

    if (deptId) {
      return buildOwnerSnapshot({
        area: areaName || null,
        department: deptName || null,
        school: schoolName || null,
        department_id: deptId,
        school_id: schoolId,
        area_id: areaId,
        source: 'ANNEXURE',
        method: 'ANNEXURE',
        unresolved: false,
      });
    }
  }

  // 3. Prior plan owner snapshot
  if (priorOwner && (priorOwner.department || priorOwner.department_id || priorOwner.departmentId)) {
    return buildOwnerSnapshot({
      area: priorOwner.area || null,
      department: priorOwner.department || null,
      school: priorOwner.school || null,
      department_id: priorOwner.department_id ?? priorOwner.departmentId ?? null,
      school_id: priorOwner.school_id ?? priorOwner.schoolId ?? null,
      area_id: priorOwner.area_id ?? priorOwner.areaId ?? null,
      source: 'PRIOR_PLAN',
      method: 'PRIOR_PLAN',
      unresolved: !priorOwner.department_id && !priorOwner.departmentId,
    });
  }

  // 4. Unresolved fallback
  return buildOwnerSnapshot({
    area: annexure?.area || null,
    department: annexure?.department || null,
    school: annexure?.school || null,
    department_id: null,
    school_id: null,
    area_id: null,
    source: 'UNRESOLVED',
    method: 'UNRESOLVED',
    unresolved: true,
  });
}

/**
 * Resolves owner for a course code given preloaded maps/sources.
 *
 * @param {object} params
 * @param {string} params.courseCode
 * @param {object} [params.sources] - { ownersMap, derivedMap, priorOfferingsMap, lookups }
 * @param {object} [params.annexureHint]
 * @returns {object} Owner snapshot
 */
function resolveOwnerForCourseCode({ courseCode, sources = {}, annexureHint = null }) {
  const result = resolveOwner({
    courseCode,
    ownersMap: sources.ownersMap,
    derivedMap: sources.derivedMap,
    priorOfferingsMap: sources.priorOfferingsMap,
    annexureHint,
    lookups: sources.lookups || {},
  });

  return buildOwnerSnapshot(result);
}

module.exports = {
  buildOwnerSnapshot,
  resolveOfferingOwner,
  resolveOwnerForCourseCode,
};
