// server/service/planning/allocation/negativeEnforcer.js
'use strict';

const { Op, QueryTypes } = require('sequelize');
const { buildIndex } = require('../crosslist/conflictIndex');
const { normalizeCourseCode } = require('../crosslist/ruleParser');
const { resolveStudentConflicts } = require('./conflictResolver');
const { STUDENT_PROFILE_CTE } = require('../studentProfileSql');

/**
 * Enforces negative cross-listing rules and past degree history across all students in the cycle.
 * Processes in chunks of 500 students with raw SQL queries to minimise memory pressure.
 *
 * Memory-optimised (v2):
 *  - raw SQL queries (no Sequelize model instances, saving ~3 KB/row)
 *  - Single combined audit query instead of two separate model findAll calls
 *  - Bulk SQL UPDATE via typed VALUES list instead of per-row .save()
 *  - Chunk size reduced from 2000 → 500 to lower peak RSS
 *
 * @param {object} params
 * @param {number} params.cycleId
 * @param {boolean} [params.excludeCompleted]
 * @param {Function} [params.onProgress]
 * @returns {Promise<{ totalStudents: number, blockedElectives: number, coreConflicts: number }>}
 */
async function enforceNegativeCrossListing(params) {
  const { cycleId, excludeCompleted = true, onProgress } = params;

  const { PlanCrossListingRule, PlanAllocation } = require('../../../models/planning');
  const sequelize = PlanAllocation.sequelize;

  // 1. Load active cycle rules (small dataset — OK as full load)
  const activeRules = await PlanCrossListingRule.findAll({
    where: { cycle_id: cycleId, status: 'ACTIVE' },
    raw: true,
  });

  const conflictIndex = buildIndex(activeRules);

  // 2. Fetch distinct students — raw query, only IDs+batch (not Sequelize instances)
  const studentRows = await sequelize.query(
    `SELECT DISTINCT student_id, batch
     FROM app.plan_allocation
     WHERE cycle_id = :cycleId`,
    { replacements: { cycleId }, type: QueryTypes.SELECT }
  );

  const totalStudents = studentRows.length;
  if (totalStudents === 0) {
    return { totalStudents: 0, blockedElectives: 0, coreConflicts: 0 };
  }

  const studentBatchMap = new Map();
  for (const s of studentRows) {
    studentBatchMap.set(s.student_id, s.batch);
  }

  const allStudentIds = Array.from(studentBatchMap.keys());

  // 3. Process in chunks of 500 students (down from 2000 — smaller peak memory)
  const CHUNK_SIZE = 500;
  let blockedElectivesTotal = 0;
  let coreConflictsTotal = 0;

  for (let i = 0; i < allStudentIds.length; i += CHUNK_SIZE) {
    const chunkIds = allStudentIds.slice(i, i + CHUNK_SIZE);

    // All queries use raw SQL to avoid Sequelize model overhead (~3 KB per instance)
    const [studentProfiles, auditRows, allocRows] = await Promise.all([
      sequelize.query(
        `${STUDENT_PROFILE_CTE}
         SELECT student_id, batch, major, secondary_major, minor
         FROM student_profiles
         WHERE student_id IN (:chunkIds)`,
        { replacements: { chunkIds }, type: QueryTypes.SELECT }
      ),
      // Single combined query for UG + PG audit — pre-filtered to COMPLETED/ENROLLED
      excludeCompleted
        ? sequelize.query(
            `SELECT student_id, course_code
             FROM (
               SELECT student_id, course_code
               FROM app.degreeprogressaudit
               WHERE student_id IN (:chunkIds)
                 AND UPPER(TRIM(COALESCE(enrollment_status, ''))) IN ('COMPLETED', 'ENROLLED')
               UNION ALL
               SELECT student_id, course_code
               FROM app.pg_degree_progress_audit
               WHERE student_id IN (:chunkIds)
                 AND UPPER(TRIM(COALESCE(enrollment_status, ''))) IN ('COMPLETED', 'ENROLLED')
             ) combined`,
            { replacements: { chunkIds }, type: QueryTypes.SELECT }
          )
        : Promise.resolve([]),
      // Raw allocation rows — only the columns we actually need
      sequelize.query(
        `SELECT id, student_id, course_code, alloc_class, status, status_reason,
                conflict_with, conflict_ack, locked, source_type
         FROM app.plan_allocation
         WHERE cycle_id = :cycleId
           AND status != 'REMOVED'
           AND student_id IN (:chunkIds)`,
        { replacements: { cycleId, chunkIds }, type: QueryTypes.SELECT }
      ),
    ]);

    const profileMap = new Map();
    for (const p of studentProfiles) {
      profileMap.set(p.student_id, {
        student_id: p.student_id,
        batch: p.batch,
        major: p.major,
        secondaryMajor: p.secondary_major,
        minor: p.minor,
      });
    }

    // Build history map from pre-filtered audit rows
    const historyMap = new Map();
    for (const historyRow of auditRows) {
      const courseCode = normalizeCourseCode(historyRow.course_code);
      if (!courseCode) continue;
      if (!historyMap.has(historyRow.student_id)) {
        historyMap.set(historyRow.student_id, new Set());
      }
      historyMap.get(historyRow.student_id).add(courseCode);
    }

    // Parse conflict_with from Postgres array format & group by student
    const allocByStudent = new Map();
    for (const alloc of allocRows) {
      // Raw query returns Postgres text[] as JS array or as '{val1,val2}' string
      if (typeof alloc.conflict_with === 'string') {
        try {
          alloc.conflict_with = alloc.conflict_with.startsWith('{')
            ? alloc.conflict_with.slice(1, -1).split(',').filter(Boolean)
            : JSON.parse(alloc.conflict_with);
        } catch { alloc.conflict_with = []; }
      } else if (!Array.isArray(alloc.conflict_with)) {
        alloc.conflict_with = [];
      }
      if (!allocByStudent.has(alloc.student_id)) {
        allocByStudent.set(alloc.student_id, []);
      }
      allocByStudent.get(alloc.student_id).push(alloc);
    }

    // Resolve conflicts per student and collect bulk update payloads (plain objects, not model instances)
    const bulkUpdates = [];

    for (const studentId of chunkIds) {
      const stuProfile = profileMap.get(studentId) || {
        student_id: studentId,
        batch: studentBatchMap.get(studentId),
      };
      const studentAllocations = allocByStudent.get(studentId) || [];
      const studentHistory = historyMap.get(studentId) || new Set();

      // resolveStudentConflicts already works with plain objects — no .toJSON() needed
      const resolved = resolveStudentConflicts(
        stuProfile,
        studentAllocations,
        studentHistory,
        conflictIndex
      );

      for (let idx = 0; idx < studentAllocations.length; idx++) {
        const original = studentAllocations[idx];
        const res = resolved[idx];

        if (original.locked && res.status !== 'BLOCKED_NEGATIVE') continue;

        let changed = false;

        if (original.status !== res.status) {
          original.status = res.status;
          original.status_reason = res.status_reason;
          changed = true;
        }
        if (original.locked && res.status === 'BLOCKED_NEGATIVE') {
          original.locked = false;
          changed = true;
        }

        const origConflicts = (original.conflict_with || []).join(',');
        const nextConflicts = (res.conflict_with || []).join(',');
        if (origConflicts !== nextConflicts) {
          original.conflict_with = res.conflict_with;
          changed = true;
        }

        if (original.conflict_ack !== res.conflict_ack && res.conflict_ack !== undefined) {
          original.conflict_ack = res.conflict_ack;
          changed = true;
        }

        if (changed) {
          bulkUpdates.push({
            id: original.id,
            status: original.status,
            status_reason: original.status_reason,
            conflict_with: original.conflict_with,
            conflict_ack: original.conflict_ack,
            locked: original.locked,
          });
        }

        if (res.status === 'BLOCKED_NEGATIVE' && res.alloc_class !== 'CORE') {
          blockedElectivesTotal++;
        }
        if (res.alloc_class === 'CORE' && res.conflict_with.length > 0) {
          coreConflictsTotal++;
        }
      }
    }

    // Bulk UPDATE via SQL — batches of 200 rows using a typed VALUES list
    // This replaces hundreds of individual UPDATE queries (one per .save() call)
    if (bulkUpdates.length > 0) {
      const SQL_BATCH = 200;
      for (let b = 0; b < bulkUpdates.length; b += SQL_BATCH) {
        const batch = bulkUpdates.slice(b, b + SQL_BATCH);

        // Build parameterised VALUES with explicit casts to prevent PostgreSQL type mismatches (e.g. bigint = text)
        const placeholders = [];
        const replacements = {};
        for (let idx = 0; idx < batch.length; idx++) {
          const u = batch[idx];
          const prefix = `u${b + idx}`;
          replacements[`${prefix}_id`] = parseInt(u.id, 10) || u.id;
          replacements[`${prefix}_status`] = u.status ?? null;
          replacements[`${prefix}_reason`] = u.status_reason ?? null;
          replacements[`${prefix}_ack`] = Boolean(u.conflict_ack);
          replacements[`${prefix}_locked`] = Boolean(u.locked);

          const conflictArr = Array.isArray(u.conflict_with) ? u.conflict_with : [];
          replacements[`${prefix}_conflicts`] = `{${conflictArr.map(c => `"${String(c).replace(/"/g, '\\"')}"`).join(',')}}`;

          placeholders.push(
            `(:${prefix}_id::bigint, :${prefix}_status::text, :${prefix}_reason::text, :${prefix}_conflicts::text[], :${prefix}_ack::boolean, :${prefix}_locked::boolean)`
          );
        }

        await sequelize.query(`
          UPDATE app.plan_allocation AS pa SET
            status = v.new_status,
            status_reason = v.new_status_reason,
            conflict_with = v.new_conflict_with,
            conflict_ack = v.new_conflict_ack,
            locked = v.new_locked,
            updated_at = now()
          FROM (VALUES ${placeholders.join(',\n')})
            AS v(id, new_status, new_status_reason, new_conflict_with, new_conflict_ack, new_locked)
          WHERE pa.id = v.id::bigint
        `, { replacements, type: QueryTypes.UPDATE });
      }
    }

    if (typeof onProgress === 'function') {
      const pct = Math.round((Math.min(i + CHUNK_SIZE, allStudentIds.length) / allStudentIds.length) * 100);
      onProgress(pct);
    }
  }

  return {
    totalStudents,
    blockedElectives: blockedElectivesTotal,
    coreConflicts: coreConflictsTotal,
  };
}

module.exports = {
  resolveStudentConflicts,
  enforceNegativeCrossListing,
};
