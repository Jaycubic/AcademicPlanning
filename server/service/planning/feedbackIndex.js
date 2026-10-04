// server/service/planning/feedbackIndex.js
'use strict';

const sequelize = require('../../config/connection');
const EndTermSemFacultyFeedback = require('../../models/EndTermSemFacultyFeedback');
const PlanFeedbackIndex = require('../../models/planning/PlanFeedbackIndex');
const { normalizeName } = require('./normalizers');

let lastRefreshEnqueuedAt = 0;

/**
 * Extracts a chronological sort integer for a term string.
 * Format: Year YYYY * 10 + Term/Sem N.
 * Fallback: Year YYYY * 10.
 * If no 4-digit year found: 0.
 *
 * Examples:
 * '2024-25 Term 1' -> 20241
 * '2024-25 Term 2' -> 20242
 * '2025-26 Term 1' -> 20251
 *
 * @param {string|null|undefined} term
 * @returns {number}
 */
function termSortKey(term) {
  if (!term) return 0;
  const str = String(term).trim();

  const yearMatch = str.match(/\b(\d{4})\b/);
  if (!yearMatch) return 0;
  const year = parseInt(yearMatch[1], 10);

  const termMatch = str.match(/(?:term|sem(?:ester)?)\s*[-_]?\s*(\d+)/i);
  if (termMatch) {
    const semNo = parseInt(termMatch[1], 10);
    return year * 10 + semNo;
  }

  return year * 10;
}

/**
 * Extracts course code from course_offering text string.
 * Finds first match of [A-Z]{2,5}\s?\d{3} and normalizes to uppercase without space.
 *
 * @param {string|null|undefined} offeringText
 * @returns {string|null}
 */
function courseCodeFromOffering(offeringText) {
  if (!offeringText) return null;
  const match = String(offeringText).match(/\b([A-Za-z]{2,5})\s?(\d{3})\b/);
  if (!match) return null;
  return `${match[1].toUpperCase()}${match[2]}`;
}

/**
 * Rebuilds the unpivoted app.plan_feedback_index table from end_term_sem_faculty_feedback.
 * Runs inside a transaction; chunks of 500 for bulk insert.
 *
 * @returns {Promise<{ rows: number, faculty_distinct: number, terms: number }>}
 */
async function rebuild() {
  const transaction = await sequelize.transaction();
  try {
    // 1. Clear existing index table
    await PlanFeedbackIndex.destroy({
      where: {},
      truncate: true,
      transaction,
    });

    const distinctNorms = new Set();
    const distinctTerms = new Set();
    let totalRows = 0;

    const pageSize = 2000;
    let offset = 0;
    let hasMore = true;

    const SLOTS = [
      {
        slot: 'PRIMARY',
        nameField: 'primary_faculty_full_name',
        instAvg: 'primary_endterm_instructor_average',
        courseAvg: 'primary_endterm_course_average',
        respCount: 'primary_endterm_response_count',
        weightedAvg: 'primary_instructor_weighted_average',
      },
      {
        slot: 'SECONDARY',
        nameField: 'secondary_faculty_full_name',
        instAvg: 'secondary_endterm_instructor_average',
        courseAvg: 'secondary_endterm_course_average',
        respCount: 'secondary_endterm_response_count',
        weightedAvg: 'secondary_instructor_weighted_average',
      },
      {
        slot: 'THIRD',
        nameField: 'third_faculty_full_name',
        instAvg: 'third_endterm_instructor_average',
        courseAvg: 'third_endterm_course_average',
        respCount: 'third_endterm_response_count',
        weightedAvg: 'third_instructor_weighted_average',
      },
      {
        slot: 'FOURTH',
        nameField: 'fourth_faculty_full_name',
        instAvg: 'fourth_endterm_instructor_average',
        courseAvg: 'fourth_endterm_course_average',
        respCount: 'fourth_endterm_response_count',
        weightedAvg: 'fourth_instructor_weighted_average',
      },
    ];

    while (hasMore) {
      const sourceRows = await EndTermSemFacultyFeedback.findAll({
        attributes: [
          'id',
          'term',
          'course_offering',
          'credits',
          'primary_faculty_full_name',
          'primary_endterm_instructor_average',
          'primary_endterm_course_average',
          'primary_endterm_response_count',
          'primary_instructor_weighted_average',
          'secondary_faculty_full_name',
          'secondary_endterm_instructor_average',
          'secondary_endterm_course_average',
          'secondary_endterm_response_count',
          'secondary_instructor_weighted_average',
          'third_faculty_full_name',
          'third_endterm_instructor_average',
          'third_endterm_course_average',
          'third_endterm_response_count',
          'third_instructor_weighted_average',
          'fourth_faculty_full_name',
          'fourth_endterm_instructor_average',
          'fourth_endterm_course_average',
          'fourth_endterm_response_count',
          'fourth_instructor_weighted_average',
        ],
        order: [['id', 'ASC']],
        limit: pageSize,
        offset,
        raw: true,
        transaction,
      });

      if (sourceRows.length === 0) {
        break;
      }

      const rowsToInsert = [];
      const builtAt = new Date();

      for (const row of sourceRows) {
        const term = row.term ? String(row.term).trim() : '';
        const offering = row.course_offering ? String(row.course_offering).trim() : '';
        if (!term || !offering) continue;

        const termSort = termSortKey(term);
        const courseCode = courseCodeFromOffering(offering);
        distinctTerms.add(term);

        for (const s of SLOTS) {
          const rawName = row[s.nameField];
          if (!rawName) continue;
          const trimmed = String(rawName).trim();
          if (!trimmed || trimmed.toLowerCase() === 'tbd') continue;

          const norm = normalizeName(trimmed);
          if (!norm) continue;

          distinctNorms.add(norm);

          const instAvg = row[s.instAvg] !== null && row[s.instAvg] !== undefined ? parseFloat(row[s.instAvg]) : null;
          const courseAvg = row[s.courseAvg] !== null && row[s.courseAvg] !== undefined ? parseFloat(row[s.courseAvg]) : null;
          const responses = row[s.respCount] !== null && row[s.respCount] !== undefined ? parseInt(row[s.respCount], 10) : null;
          const weightedAvg = row[s.weightedAvg] !== null && row[s.weightedAvg] !== undefined ? parseFloat(row[s.weightedAvg]) : null;
          const credits = row.credits !== null && row.credits !== undefined ? parseInt(row.credits, 10) : null;

          rowsToInsert.push({
            faculty_norm: norm,
            faculty_name_raw: trimmed,
            slot: s.slot,
            term,
            term_sort: termSort,
            course_offering: offering,
            course_code: courseCode,
            instructor_avg: isNaN(instAvg) ? null : instAvg,
            course_avg: isNaN(courseAvg) ? null : courseAvg,
            responses: isNaN(responses) ? null : responses,
            weighted_avg: isNaN(weightedAvg) ? null : weightedAvg,
            credits: isNaN(credits) ? null : credits,
            source_row_id: row.id,
            built_at: builtAt,
          });
        }
      }

      // Bulk insert in chunks of 500
      const CHUNK_SIZE = 500;
      for (let i = 0; i < rowsToInsert.length; i += CHUNK_SIZE) {
        const chunk = rowsToInsert.slice(i, i + CHUNK_SIZE);
        await PlanFeedbackIndex.bulkCreate(chunk, { transaction });
      }

      totalRows += rowsToInsert.length;
      offset += pageSize;
      if (sourceRows.length < pageSize) {
        hasMore = false;
      }
    }

    await transaction.commit();
    return {
      rows: totalRows,
      faculty_distinct: distinctNorms.size,
      terms: distinctTerms.size,
    };
  } catch (err) {
    await transaction.rollback();
    console.error('[feedbackIndex.rebuild] Error rebuilding feedback index:', err);
    throw err;
  }
}

/**
 * Checks if feedback index is stale (> 24 hours old or empty).
 * Enqueues a refresh job if needed (at most once every 10 minutes).
 *
 * @returns {Promise<boolean>} true if stale, false if fresh
 */
async function checkStalenessAndEnqueue() {
  try {
    const [meta] = await sequelize.query(
      `SELECT COUNT(*)::int AS total, MAX(built_at) AS max_built FROM app.plan_feedback_index`,
      { type: sequelize.QueryTypes.SELECT }
    );

    const count = Number(meta?.total) || 0;
    const maxBuilt = meta?.max_built ? new Date(meta.max_built).getTime() : 0;
    const isStale = count === 0 || maxBuilt < Date.now() - 24 * 60 * 60 * 1000;

    if (isStale) {
      const now = Date.now();
      if (now - lastRefreshEnqueuedAt > 10 * 60 * 1000) {
        lastRefreshEnqueuedAt = now;
        try {
          const { addPlanningJob } = require('../../queues/planningQueue');
          await addPlanningJob('FEEDBACK_INDEX_REFRESH', {});
        } catch (queueErr) {
          console.error('[checkStalenessAndEnqueue] Failed to enqueue FEEDBACK_INDEX_REFRESH job:', queueErr.message);
        }
      }
    }

    return isStale;
  } catch (err) {
    console.error('[checkStalenessAndEnqueue] Error checking index staleness:', err.message);
    return false;
  }
}

module.exports = {
  termSortKey,
  courseCodeFromOffering,
  rebuild,
  checkStalenessAndEnqueue,
};
