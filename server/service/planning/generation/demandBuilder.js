// server/service/planning/generation/demandBuilder.js
'use strict';

const { normalizeSemester, parseCredits } = require('../normalizers');
const { isDemandCohort } = require('./cohortStrategy');
const { resolveAttributes, resolveEffectiveCapacity } = require('./generationRules');
const { resolveOfferingOwner } = require('./ownershipResolver');
const { createOfferingIR } = require('../contracts/planIR');

/**
 * Aggregates student demand from raw ledger rows (if provided as unaggregated rows)
 * or normalizes rows that were pre-aggregated by SQL.
 *
 * Distinct student counting:
 * - If rows have student_id, counts distinct student_id per (batch, semester, course_code).
 * - If rows are already aggregated (have demand or demandCount), uses those numbers.
 *
 * @param {object} params
 * @param {Array<object>} params.demandRows - Raw or pre-aggregated ledger rows
 * @param {object} [params.config] - Planning config
 * @returns {Array<object>} Aggregated offering demand items
 */
function aggregateDemand({ demandRows = [], config = {} } = {}) {
  if (!Array.isArray(demandRows) || demandRows.length === 0) {
    return [];
  }

  // Check if rows are already pre-aggregated by SQL
  const isPreAggregated = demandRows.length > 0 && (demandRows[0].demand !== undefined || demandRows[0].demandCount !== undefined);

  if (isPreAggregated) {
    return demandRows.map((row) => {
      const batch = String(row.batch || '').trim();
      const semNorm = normalizeSemester(row.semester);
      const semester = semNorm.label || String(row.semester || '').trim();
      const courseCode = String(row.course_code || row.courseCode || '').trim().toUpperCase();

      const attrPairs = Array.isArray(row.attr_pairs)
        ? row.attr_pairs
        : (row.attrPairs || []);

      const { majorAttribute, minorAttribute } = resolveAttributes(attrPairs);

      return {
        key: `${batch}|${semester}|${courseCode}`,
        batch,
        semester,
        semesterUnit: semNorm.unit || null,
        semesterNo: semNorm.no !== null ? semNorm.no : null,
        courseCode,
        courseTitle: row.course_title || row.courseTitle || '',
        creditsText: row.credits_text || row.credits || '',
        demandCount: parseInt(row.demand ?? row.demandCount ?? 0, 10),
        majorDemand: parseInt(row.major_demand ?? row.majorDemand ?? 0, 10),
        secondaryMajorDemand: parseInt(row.secondary_major_demand ?? row.secondaryMajorDemand ?? 0, 10),
        minorDemand: parseInt(row.minor_demand ?? row.minorDemand ?? 0, 10),
        annexureCapacity: row.annexure_capacity !== undefined ? row.annexure_capacity : row.capacity,
        sessions: row.sessions ? parseInt(row.sessions, 10) : 0,
        annexureId: row.annexure_id || row.id || null,
        ann_department: row.ann_department || row.department || null,
        ann_area: row.ann_area || row.area || null,
        majorAttribute,
        minorAttribute,
      };
    });
  }

  // Aggregate in memory from individual student rows
  const groups = new Map();

  for (const r of demandRows) {
    if (!r.batch || !r.course_code) continue;
    const batch = String(r.batch).trim();
    const semNorm = normalizeSemester(r.semester);
    const semester = semNorm.label || String(r.semester || '').trim();
    const courseCode = String(r.course_code).trim().toUpperCase();
    const key = `${batch}|${semester}|${courseCode}`;

    if (!groups.has(key)) {
      groups.set(key, {
        key,
        batch,
        semester,
        semesterUnit: semNorm.unit || null,
        semesterNo: semNorm.no !== null ? semNorm.no : null,
        courseCode,
        courseTitle: r.course_title || '',
        creditsText: r.credits || '',
        studentIds: new Set(),
        majorStudentIds: new Set(),
        secMajorStudentIds: new Set(),
        minorStudentIds: new Set(),
        annexureCapacity: r.capacity || null,
        sessions: r.sessions ? parseInt(r.sessions, 10) : 0,
        annexureId: r.annexure_id || r.id || null,
        ann_department: r.department || null,
        ann_area: r.area || null,
        attrPairs: [],
      });
    }

    const g = groups.get(key);
    const studentId = r.student_id ? String(r.student_id).trim() : null;
    const src = String(r.source_type || '').toUpperCase();

    if (studentId) {
      g.studentIds.add(studentId);
      if (src === 'MAJOR') {
        g.majorStudentIds.add(studentId);
      } else if (src === 'SECONDARY_MAJOR') {
        g.secMajorStudentIds.add(studentId);
      } else if (src === 'MINOR') {
        g.minorStudentIds.add(studentId);
      }
    }

    if (r.attribute) {
      g.attrPairs.push({ source_type: src, attribute: r.attribute });
    }
  }

  return Array.from(groups.values()).map((g) => {
    const { majorAttribute, minorAttribute } = resolveAttributes(g.attrPairs);
    return {
      key: g.key,
      batch: g.batch,
      semester: g.semester,
      semesterUnit: g.semesterUnit,
      semesterNo: g.semesterNo,
      courseCode: g.courseCode,
      courseTitle: g.courseTitle,
      creditsText: g.creditsText,
      demandCount: g.studentIds.size,
      majorDemand: g.majorStudentIds.size,
      secondaryMajorDemand: g.secMajorStudentIds.size,
      minorDemand: g.minorStudentIds.size,
      annexureCapacity: g.annexureCapacity,
      sessions: g.sessions,
      annexureId: g.annexureId,
      ann_department: g.ann_department,
      ann_area: g.ann_area,
      majorAttribute,
      minorAttribute,
    };
  });
}

/**
 * Builds index maps of Annexure rows for joining with demand items.
 *
 * @param {Array<object>} annexureRows
 * @returns {{ byFullKey: Map<string, object>, byCode: Map<string, object> }}
 */
function buildAnnexureIndex(annexureRows = []) {
  const byFullKey = new Map();
  const byCode = new Map();

  for (const row of annexureRows) {
    const batch = String(row.batch || '').trim();
    const semNorm = normalizeSemester(row.semester);
    const semester = semNorm.label || String(row.semester || '').trim();
    const code = String(row.course_code || '').trim().toUpperCase();

    const fullKey = `${batch}|${semester}|${code}`;
    if (!byFullKey.has(fullKey)) {
      byFullKey.set(fullKey, row);
    }
    if (!byCode.has(code)) {
      byCode.set(code, row);
    }
  }

  return { byFullKey, byCode };
}

/**
 * Merges Annexure metadata into a demand item.
 *
 * @param {object} params
 * @param {object} params.demand - Aggregated demand item
 * @param {object} params.annexureIndex - Index from buildAnnexureIndex
 * @returns {object} Merged offering data
 */
function mergeAnnexureMetadata({ demand, annexureIndex = {} }) {
  const { byFullKey, byCode } = annexureIndex;
  const match = (byFullKey && byFullKey.get(demand.key)) || (byCode && byCode.get(demand.courseCode)) || null;

  const courseTitle = demand.courseTitle || match?.course_title || '';
  const creditsRaw = demand.creditsText || match?.credits || '0';
  const creditsNum = parseCredits(creditsRaw);
  const credits = !Number.isNaN(creditsNum) ? creditsNum : 0;

  const area = match?.area || demand.ann_area || null;
  const department = match?.department || demand.ann_department || null;
  const sessions = demand.sessions || (match?.sessions ? parseInt(match.sessions, 10) : 0);
  const annexureId = demand.annexureId || match?.id || null;

  return {
    ...demand,
    courseTitle,
    credits,
    creditsRaw,
    area,
    department,
    sessions,
    annexureId,
    annexureRow: match,
  };
}

/**
 * Derives major and minor attributes from row pairs.
 * @param {object} params
 * @param {Array} params.rows
 * @returns {{ majorAttribute: string|null, minorAttribute: string|null }}
 */
function deriveOfferingAttributes({ rows = [] } = {}) {
  return resolveAttributes(rows);
}

/**
 * Builds all demand-driven offerings for a cycle from generation inputs (§6).
 *
 * @param {object} params
 * @param {object} params.inputs - Loaded inputs from inputLoader
 * @param {object} params.context - Generation context
 * @returns {Promise<Array<object>>} Array of Offering IR objects
 */
async function buildDemandOfferings({ inputs = {}, context = {} } = {}) {
  const cycle = inputs.cycle || {};
  const academicYear = cycle.academic_year || context.academicYear || '';
  const config = cycle.config || context.options || {};
  const demandRows = inputs.demandRows || [];
  const annexureRows = inputs.annexureRows || [];
  const policies = inputs.coursePolicies || [];
  const ownersMap = new Map();
  if (Array.isArray(inputs.courseOwners)) {
    for (const o of inputs.courseOwners) {
      if (o.course_code) ownersMap.set(String(o.course_code).trim().toUpperCase(), o);
    }
  }

  // 1. Aggregate demand
  const aggregated = aggregateDemand({ demandRows, config });

  // 2. Build Annexure index
  const annexureIndex = buildAnnexureIndex(annexureRows);

  const demandOfferings = [];

  for (const item of aggregated) {
    // Check if this batch is a demand cohort in target AY
    if (!isDemandCohort({ batch: item.batch, academicYear, config })) {
      continue;
    }

    // 3. Merge Annexure metadata
    const merged = mergeAnnexureMetadata({ demand: item, annexureIndex });

    if (!merged.annexureRow && context && typeof context.warnings === 'object') {
      const msg = `No Annexure curriculum entry found for ${merged.key}`;
      if (Array.isArray(context.warnings)) {
        context.warnings.push({
          code: 'PLANNING_INPUT_INCONSISTENT',
          message: msg,
          details: { key: merged.key, course_code: merged.courseCode },
        });
      }
    }

    // 4. Resolve effective capacity (§10)
    const { capacity: resolvedCap } = resolveEffectiveCapacity({
      cycle,
      offering: merged,
      policies,
      annexureCapacity: merged.annexureCapacity || merged.annexureRow?.capacity,
    });

    // 5. Resolve ownership (§9)
    const owner = resolveOfferingOwner({
      annexure: merged.annexureRow || { department: merged.department, area: merged.area },
      manualOwner: ownersMap.get(merged.courseCode),
      lookups: inputs.lookups,
    });

    // 6. Build Offering IR
    const offeringIR = createOfferingIR({
      key: merged.key,
      batch: merged.batch,
      semester: merged.semester,
      semesterUnit: merged.semesterUnit,
      semesterNo: merged.semesterNo,
      courseCode: merged.courseCode,
      courseTitle: merged.courseTitle,
      credits: merged.credits,
      area: owner.area || merged.area,
      department: owner.department || merged.department,
      school: owner.school || null,
      departmentId: owner.departmentId || null,
      schoolId: owner.schoolId || null,
      majorAttribute: merged.majorAttribute,
      minorAttribute: merged.minorAttribute,
      demandCount: merged.demandCount,
      majorDemand: merged.majorDemand,
      secondaryMajorDemand: merged.secondaryMajorDemand,
      minorDemand: merged.minorDemand,
      capacityResolved: resolvedCap,
      sessions: merged.sessions,
      source: 'DEMAND',
      annexureId: merged.annexureId,
      sections: [], // Sections are computed by Rust in Phase 3
    });

    demandOfferings.push(offeringIR);
  }

  return demandOfferings;
}

module.exports = {
  aggregateDemand,
  buildAnnexureIndex,
  mergeAnnexureMetadata,
  deriveOfferingAttributes,
  buildDemandOfferings,
};
