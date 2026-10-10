// server/service/planning/editing/editSelectors.js
'use strict';

const { Op } = require('sequelize');
const { PlanSection, PlanOffering, PlanCycle } = require('../../../models/planning');
const sequelize = require('../../../config/connection');

/**
 * Normalizes an input value into an array of strings/numbers.
 * @param {any} val
 * @returns {any[]}
 */
function toArray(val) {
  if (val === undefined || val === null) return [];
  if (Array.isArray(val)) return val.filter(v => v !== undefined && v !== null && v !== '');
  if (typeof val === 'string') {
    return val.split(',').map(s => s.trim()).filter(Boolean);
  }
  return [val];
}

/**
 * Normalizes filter parameters into a clean, predictable shape.
 * @param {object} rawFilters
 * @returns {object}
 */
function normalizeFilters(rawFilters = {}) {
  const f = typeof rawFilters === 'object' && rawFilters !== null ? rawFilters : {};

  return {
    section_pks: toArray(f.section_pks || f.section_ids || f.ids).map(n => parseInt(n, 10)).filter(n => !isNaN(n)),
    offering_ids: toArray(f.offering_ids).map(n => parseInt(n, 10)).filter(n => !isNaN(n)),
    batch: toArray(f.batch).map(String),
    semester: toArray(f.semester).map(String),
    course_code: toArray(f.course_code).map(s => String(s).trim().toUpperCase()),
    department_id: toArray(f.department_id).map(n => parseInt(n, 10)).filter(n => !isNaN(n)),
    school_id: toArray(f.school_id).map(n => parseInt(n, 10)).filter(n => !isNaN(n)),
    area: toArray(f.area).map(String),
    section_id: toArray(f.section_id).map(s => String(s).trim().toUpperCase()),
    section_letter: toArray(f.section_letter).map(s => String(s).trim().toUpperCase()),
    faculty_id: toArray(f.faculty_id).map(n => parseInt(n, 10)).filter(n => !isNaN(n)),
    faculty_status: f.faculty_status ? String(f.faculty_status).toUpperCase() : 'ALL',
    owner_status: f.owner_status ? String(f.owner_status).toUpperCase() : 'ALL',
    locked: f.locked !== undefined && f.locked !== 'ALL' ? Boolean(f.locked) : 'ALL',
    status: f.status ? String(f.status).toUpperCase() : 'ACTIVE',
    source: f.source ? String(f.source).toUpperCase() : 'ALL',
    has_remark: f.has_remark !== undefined && f.has_remark !== 'ALL' ? Boolean(f.has_remark) : 'ALL',
  };
}

/**
 * Applies security scoping to filters based on user role and permissions.
 * Non-admins have their department_id / school_id strictly intersected with authorized scope.
 * @param {object} filters
 * @param {object} user
 * @param {object} scope
 * @returns {{ scopedFilters: object, noAccess: boolean }}
 */
function applyScopeRestrictions(filters, user, scope) {
  const isAdmin = (scope && scope.is_admin) || (user && user.role === 'admin');
  if (isAdmin) {
    return { scopedFilters: { ...filters }, noAccess: false };
  }

  const allowedDeptIds = (scope?.departments || [])
    .map(d => Number(d.id))
    .filter(id => !isNaN(id));

  const allowedSchoolIds = (scope?.schools || [])
    .map(s => Number(s.id))
    .filter(id => !isNaN(id));

  // If user has neither allowed departments nor schools, access is denied
  if (allowedDeptIds.length === 0 && allowedSchoolIds.length === 0) {
    return { scopedFilters: filters, noAccess: true };
  }

  const scoped = { ...filters };

  if (scoped.department_id.length > 0) {
    // Intersect client-supplied department_ids with allowed department_ids
    scoped.department_id = scoped.department_id.filter(id => allowedDeptIds.includes(id));
    if (scoped.department_id.length === 0 && allowedDeptIds.length > 0) {
      return { scopedFilters: scoped, noAccess: true };
    }
  } else if (allowedDeptIds.length > 0) {
    scoped.department_id = [...allowedDeptIds];
  }

  if (scoped.school_id.length > 0) {
    scoped.school_id = scoped.school_id.filter(id => allowedSchoolIds.includes(id));
    if (scoped.school_id.length === 0 && allowedSchoolIds.length > 0) {
      return { scopedFilters: scoped, noAccess: true };
    }
  }

  return { scopedFilters: scoped, noAccess: false };
}

/**
 * Builds where clause for sections based on normalized filters.
 * @param {number} cycleId
 * @param {object} filters
 * @returns {object} Sequelize where object
 */
function buildSectionWhere(cycleId, filters) {
  const where = { cycle_id: cycleId };

  if (filters.section_pks.length > 0) {
    where.id = { [Op.in]: filters.section_pks };
  }

  if (filters.offering_ids.length > 0) {
    where.offering_id = { [Op.in]: filters.offering_ids };
  }

  if (filters.batch.length > 0) {
    where.batch = { [Op.in]: filters.batch };
  }

  if (filters.semester.length > 0) {
    where.semester = { [Op.in]: filters.semester };
  }

  if (filters.course_code.length > 0) {
    where.course_code = { [Op.in]: filters.course_code };
  }

  if (filters.section_id.length > 0) {
    where.section_id = { [Op.in]: filters.section_id };
  }

  if (filters.section_letter.length > 0) {
    where.section_letters = { [Op.in]: filters.section_letter };
  }

  if (filters.status !== 'ALL') {
    where.status = filters.status;
  }

  if (filters.source !== 'ALL') {
    where.source = filters.source;
  }

  if (filters.locked !== 'ALL') {
    where.locked = filters.locked;
  }

  if (filters.has_remark !== 'ALL') {
    if (filters.has_remark) {
      where.remark = { [Op.and]: [{ [Op.ne]: null }, { [Op.ne]: '' }] };
    } else {
      where[Op.or] = [{ remark: null }, { remark: '' }];
    }
  }

  return where;
}

/**
 * Builds offering where clause for joined offering queries.
 * @param {number} cycleId
 * @param {object} filters
 * @returns {object} Sequelize where object
 */
function buildOfferingWhere(cycleId, filters) {
  const where = { cycle_id: cycleId };

  if (filters.offering_ids.length > 0) {
    where.id = { [Op.in]: filters.offering_ids };
  }

  if (filters.batch.length > 0) {
    where.batch = { [Op.in]: filters.batch };
  }

  if (filters.semester.length > 0) {
    where.semester = { [Op.in]: filters.semester };
  }

  if (filters.course_code.length > 0) {
    where.course_code = { [Op.in]: filters.course_code };
  }

  if (filters.department_id.length > 0) {
    where.department_id = { [Op.in]: filters.department_id };
  }

  if (filters.school_id.length > 0) {
    where.school_id = { [Op.in]: filters.school_id };
  }

  if (filters.area.length > 0) {
    where.area = { [Op.in]: filters.area };
  }

  if (filters.owner_status !== 'ALL') {
    if (filters.owner_status === 'MISSING') {
      where.department_id = null;
    } else if (filters.owner_status === 'ASSIGNED') {
      where.department_id = { [Op.ne]: null };
    }
  }

  return where;
}

/**
 * Resolves section selector to matching sections in DB.
 * Guarantees safe output, limits preview sample to bounded count.
 * @param {object} params
 * @param {number} params.cycleId
 * @param {object} [params.filters]
 * @param {object} [params.transaction]
 * @param {object} [params.user]
 * @param {object} [params.scope]
 * @param {number} [params.sampleLimit=20]
 * @param {boolean} [params.lockForUpdate=false]
 * @returns {Promise<{ matched_count: number, targets: Array<object>, targetIds: number[], sample: Array<object>, warnings: Array<object> }>}
 */
async function resolveSectionSelector({
  cycleId,
  filters = {},
  transaction = null,
  user = null,
  scope = null,
  sampleLimit = 20,
  lockForUpdate = false,
}) {
  const normalized = normalizeFilters(filters);
  const { scopedFilters, noAccess } = applyScopeRestrictions(normalized, user, scope);

  if (noAccess) {
    return {
      matched_count: 0,
      targets: [],
      targetIds: [],
      sample: [],
      warnings: [{ code: 'NO_ACCESS', message: 'User does not have access to any matching departments.' }],
    };
  }

  const sectionWhere = buildSectionWhere(cycleId, scopedFilters);
  const offeringWhere = buildOfferingWhere(cycleId, scopedFilters);

  // Offering include condition
  const offeringInclude = {
    model: PlanOffering,
    as: 'offering',
    where: offeringWhere,
    required: true,
  };

  // Find all matching sections
  const findOptions = {
    where: sectionWhere,
    include: [offeringInclude],
    order: [
      ['batch', 'ASC'],
      ['semester', 'ASC'],
      ['course_code', 'ASC'],
      ['seq', 'ASC'],
      ['id', 'ASC'],
    ],
    transaction,
  };

  if (lockForUpdate && transaction) {
    findOptions.lock = transaction.LOCK.UPDATE;
  }

  const sections = await PlanSection.findAll(findOptions);
  const matched_count = sections.length;

  if (matched_count === 0) {
    return {
      matched_count: 0,
      targets: [],
      targetIds: [],
      sample: [],
      warnings: [{ code: 'NO_MATCHES', message: 'No sections matched the selected filters.' }],
    };
  }

  const targetIds = sections.map(s => s.id);
  const sampleSections = sections.slice(0, sampleLimit);

  const sample = sampleSections.map(s => ({
    id: s.id,
    section_id: s.section_id,
    offering_id: s.offering_id,
    batch: s.batch,
    semester: s.semester,
    course_code: s.course_code,
    course_title: s.offering?.course_title || '',
    seq: s.seq,
    section_letters: s.section_letters,
    capacity: s.capacity,
    enrolled: s.enrolled,
    revision: s.revision,
    locked: s.locked,
    status: s.status,
    major_attribute: s.major_attribute,
    minor_attribute: s.minor_attribute,
    remark: s.remark,
    department: s.offering?.department || '',
    department_id: s.offering?.department_id || null,
  }));

  const warnings = [];
  if (matched_count > 500) {
    warnings.push({
      code: 'LARGE_MATCH_COUNT',
      message: `Operation matches ${matched_count} rows. Showing first ${sampleLimit} in preview.`,
    });
  }

  return {
    matched_count,
    targets: sections,
    targetIds,
    sample,
    warnings,
  };
}

/**
 * Resolves offering selector to matching offerings in DB.
 * @param {object} params
 * @param {number} params.cycleId
 * @param {object} [params.filters]
 * @param {object} [params.transaction]
 * @param {object} [params.user]
 * @param {object} [params.scope]
 * @param {number} [params.sampleLimit=20]
 * @param {boolean} [params.lockForUpdate=false]
 * @returns {Promise<{ matched_count: number, targets: Array<object>, targetIds: number[], sample: Array<object>, warnings: Array<object> }>}
 */
async function resolveOfferingSelector({
  cycleId,
  filters = {},
  transaction = null,
  user = null,
  scope = null,
  sampleLimit = 20,
  lockForUpdate = false,
}) {
  const normalized = normalizeFilters(filters);
  const { scopedFilters, noAccess } = applyScopeRestrictions(normalized, user, scope);

  if (noAccess) {
    return {
      matched_count: 0,
      targets: [],
      targetIds: [],
      sample: [],
      warnings: [{ code: 'NO_ACCESS', message: 'User does not have access to any matching departments.' }],
    };
  }

  const offeringWhere = buildOfferingWhere(cycleId, scopedFilters);

  const findOptions = {
    where: offeringWhere,
    include: [
      {
        model: PlanSection,
        as: 'sections',
        where: { status: 'ACTIVE' },
        required: false,
      },
    ],
    order: [
      ['batch', 'ASC'],
      ['semester', 'ASC'],
      ['course_code', 'ASC'],
      ['id', 'ASC'],
    ],
    transaction,
  };

  if (lockForUpdate && transaction) {
    findOptions.lock = transaction.LOCK.UPDATE;
  }

  const offerings = await PlanOffering.findAll(findOptions);
  const matched_count = offerings.length;

  if (matched_count === 0) {
    return {
      matched_count: 0,
      targets: [],
      targetIds: [],
      sample: [],
      warnings: [{ code: 'NO_MATCHES', message: 'No offerings matched the selected filters.' }],
    };
  }

  const targetIds = offerings.map(o => o.id);
  const sample = offerings.slice(0, sampleLimit).map(o => ({
    id: o.id,
    batch: o.batch,
    semester: o.semester,
    course_code: o.course_code,
    course_title: o.course_title,
    credits: o.credits,
    demand_count: o.demand_count,
    sections_count: o.sections ? o.sections.length : 0,
    department: o.department,
    department_id: o.department_id,
    revision: o.revision,
    status: o.status,
  }));

  const warnings = [];
  if (matched_count > 500) {
    warnings.push({
      code: 'LARGE_MATCH_COUNT',
      message: `Operation matches ${matched_count} offerings. Showing first ${sampleLimit} in preview.`,
    });
  }

  return {
    matched_count,
    targets: offerings,
    targetIds,
    sample,
    warnings,
  };
}

module.exports = {
  normalizeFilters,
  applyScopeRestrictions,
  buildSectionWhere,
  buildOfferingWhere,
  resolveSectionSelector,
  resolveOfferingSelector,
};
