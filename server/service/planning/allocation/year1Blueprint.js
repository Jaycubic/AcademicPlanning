'use strict';
// Year-1 allocation blueprint.
//
// The first-year allocation map (which foundation/core/elective courses a new batch takes, term by term) barely
// changes from one intake to the next, while the Annexure for the new intake is usually updated much later in the
// year. So the first-year map is kept once (app.plan_year1_blueprint) and copied forward: when a first-year batch has
// no Annexure rows of its own for the academic year, allocation runs on blueprint rows materialised into app.annexure
// (code prefix 'bpy1-'). The moment the batch's real Annexure rows exist, the blueprint copies are removed and the
// real rows win. The blueprint is refreshed from every real first-year Annexure it sees.

const { annexureYearNumberSql } = require('./batchAcademicYear');

// app.annexure.document is a full-text vector rebuilt by a trigger, so blueprint copies are recognised by their code.
const BLUEPRINT_CODE_PREFIX = 'bpy1-';

const COPIED_FIELDS = [
  'semester', 'course_code', 'course_title', 'credits', 'capacity', 'year', 'attribute', 'category',
  'short_name', 'department', 'area', 'course_type', 'sessions',
];

/** 'UGLE2026' -> 'UGLE', 'pgpei2027' -> 'PGPEI'; null when there is no alphabetic family or no intake year. */
function familyOfBatch(batch) {
  const m = String(batch || '').trim().toUpperCase().match(/^([A-Z]+)\s*(\d{4})$/);
  return m ? m[1] : null;
}

/** Blueprint rows -> Annexure-shaped rows for a new first-year batch. Duplicates (same semester/course/category/area) collapse. */
function blueprintToAnnexureRows(blueprintRows, { targetBatch, academicYear }) {
  const seen = new Set();
  const out = [];
  for (const b of blueprintRows || []) {
    const key = [b.semester, b.course_code, b.category, b.area].map(v => String(v ?? '').trim().toUpperCase()).join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    const row = {
      batch: targetBatch,
      academic_year: academicYear,
      code: `${BLUEPRINT_CODE_PREFIX}${targetBatch}-${academicYear}-${out.length + 1}`,
    };
    for (const f of COPIED_FIELDS) row[f] = b[f] ?? null;
    out.push(row);
  }
  return out;
}

/** A first-year batch with no Annexure rows of its own (blueprint copies do not count) needs the blueprint. */
function needsBlueprint({ cohortYear, ownAnnexureRows }) {
  return Number(cohortYear) === 1 && Number(ownAnnexureRows) === 0;
}

/**
 * A first-year Annexure only replaces the blueprint when it looks complete: a partial load (under half the size of the
 * largest blueprint already held for the family) is ignored so the blueprint is never degraded by a half-finished import.
 */
function shouldCapture({ newRows, largestExistingRows }) {
  if (!largestExistingRows) return newRows > 0;
  return newRows >= largestExistingRows * 0.5;
}

// ── Database side ──────────────────────────────────────────────────────────────────────────────

/** Copy a first-year batch's real Annexure rows into the blueprint (replacing that family's rows for the same source AY). */
async function captureYear1Blueprint(sequelize, { academicYear, batch, transaction }) {
  const family = familyOfBatch(batch);
  if (!family) return 0;

  const [{ new_rows: newRows }] = await sequelize.query(
    `SELECT count(*)::int AS new_rows FROM (
       SELECT DISTINCT a.semester, a.course_code, a.category, a.area
         FROM app.annexure a
        WHERE a.academic_year = :academicYear AND a.batch = :batch
          AND a.code NOT LIKE '${BLUEPRINT_CODE_PREFIX}%'
          AND ${annexureYearNumberSql('a.year')} = 1) x`,
    { replacements: { academicYear, batch }, type: 'SELECT', transaction }
  );
  const [{ largest }] = await sequelize.query(
    `SELECT COALESCE(max(c), 0)::int AS largest FROM (
       SELECT count(*) AS c FROM app.plan_year1_blueprint
        WHERE family = :family AND source_academic_year <> :academicYear
        GROUP BY source_academic_year) y`,
    { replacements: { family, academicYear }, type: 'SELECT', transaction }
  );
  if (!shouldCapture({ newRows, largestExistingRows: largest })) return 0;

  await sequelize.query(
    `DELETE FROM app.plan_year1_blueprint WHERE family = :family AND source_academic_year = :academicYear`,
    { replacements: { family, academicYear }, transaction }
  );
  await sequelize.query(
    `INSERT INTO app.plan_year1_blueprint
       (family, source_academic_year, source_batch, semester, course_code, course_title, credits, capacity, year,
        attribute, category, short_name, department, area, course_type, sessions, code)
     SELECT DISTINCT ON (a.semester, a.course_code, a.category, a.area)
            :family, a.academic_year, a.batch, a.semester, a.course_code, a.course_title, a.credits, a.capacity, a.year,
            a.attribute, a.category, a.short_name, a.department, a.area, a.course_type, a.sessions, a.code
       FROM app.annexure a
      WHERE a.academic_year = :academicYear
        AND a.batch = :batch
        AND a.code NOT LIKE '${BLUEPRINT_CODE_PREFIX}%'
        AND ${annexureYearNumberSql('a.year')} = 1
      ORDER BY a.semester, a.course_code, a.category, a.area, a.id`,
    { replacements: { family, academicYear, batch }, transaction }
  );
  const [{ n }] = await sequelize.query(
    `SELECT count(*)::int AS n FROM app.plan_year1_blueprint WHERE family = :family AND source_academic_year = :academicYear`,
    { replacements: { family, academicYear }, type: 'SELECT', transaction }
  );
  return n;
}

/**
 * For each first-year batch of the run: if it has its own Annexure rows, refresh the blueprint from them and drop any
 * blueprint copies; if not, copy the family's latest earlier blueprint into app.annexure so allocation can run.
 * `cohortYearByBatch` maps batch code -> year of study in the academic year (1 = first year).
 * Returns { materialized: {batch: rows}, captured: {batch: rows}, missing: [batch] }.
 */
async function syncYear1Blueprint(sequelize, { academicYear, batches, cohortYearByBatch, transaction }) {
  const result = { materialized: {}, captured: {}, missing: [] };
  for (const batch of batches) {
    const cohortYear = cohortYearByBatch[batch] ?? cohortYearByBatch[String(batch).toUpperCase()];
    if (Number(cohortYear) !== 1) continue;
    const family = familyOfBatch(batch);
    if (!family) continue;

    const [{ n }] = await sequelize.query(
      `SELECT count(*)::int AS n FROM app.annexure
        WHERE academic_year = :academicYear AND batch = :batch AND code NOT LIKE '${BLUEPRINT_CODE_PREFIX}%'`,
      { replacements: { academicYear, batch }, type: 'SELECT', transaction }
    );

    // Always clear stale blueprint copies for this batch/year first; they are rebuilt below if still needed.
    await sequelize.query(
      `DELETE FROM app.annexure WHERE academic_year = :academicYear AND batch = :batch AND code LIKE '${BLUEPRINT_CODE_PREFIX}%'`,
      { replacements: { academicYear, batch }, transaction }
    );

    if (!needsBlueprint({ cohortYear, ownAnnexureRows: n })) {
      result.captured[batch] = await captureYear1Blueprint(sequelize, { academicYear, batch, transaction });
      continue;
    }

    const source = await sequelize.query(
      `SELECT * FROM app.plan_year1_blueprint
        WHERE family = :family
          AND source_academic_year = (
            SELECT max(source_academic_year) FROM app.plan_year1_blueprint
             WHERE family = :family AND source_academic_year < :academicYear)
        ORDER BY semester, course_code, category, area`,
      { replacements: { family, academicYear }, type: 'SELECT', transaction }
    );
    if (source.length === 0) { result.missing.push(batch); continue; }

    const rows = blueprintToAnnexureRows(source, { targetBatch: batch, academicYear });
    for (const r of rows) {
      await sequelize.query(
        `INSERT INTO app.annexure
           (academic_year, batch, semester, course_code, course_title, credits, capacity, year, attribute, category,
            short_name, department, area, course_type, sessions, code, created_at, updated_at)
         VALUES
           (:academic_year, :batch, :semester, :course_code, :course_title, :credits, :capacity, :year, :attribute, :category,
            :short_name, :department, :area, :course_type, :sessions, :code, now(), now())`,
        { replacements: r, transaction }
      );
    }
    result.materialized[batch] = rows.length;
  }
  return result;
}

module.exports = {
  BLUEPRINT_CODE_PREFIX,
  familyOfBatch,
  blueprintToAnnexureRows,
  needsBlueprint,
  shouldCapture,
  captureYear1Blueprint,
  syncYear1Blueprint,
};
