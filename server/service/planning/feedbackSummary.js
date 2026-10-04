// server/service/planning/feedbackSummary.js
'use strict';

/**
 * Computes a weighted average from an array of items with val and weight properties.
 * Falls back to unweighted mean if total weight is 0.
 *
 * @param {Array<{ val: number, weight: number }>} items
 * @returns {{ avg: number|null, totalWeight: number }}
 */
function weightedAverage(items) {
  if (!items || items.length === 0) return { avg: null, totalWeight: 0 };

  let weightedSum = 0;
  let totalWeight = 0;
  let simpleSum = 0;
  let validCount = 0;

  for (const item of items) {
    if (typeof item.val === 'number' && !isNaN(item.val) && item.val > 0) {
      simpleSum += item.val;
      validCount++;
      const w = typeof item.weight === 'number' && !isNaN(item.weight) && item.weight > 0 ? item.weight : 0;
      weightedSum += item.val * w;
      totalWeight += w;
    }
  }

  if (validCount === 0) return { avg: null, totalWeight: 0 };

  if (totalWeight > 0) {
    const avg = Number((weightedSum / totalWeight).toFixed(2));
    return { avg, totalWeight };
  }

  const avg = Number((simpleSum / validCount).toFixed(2));
  return { avg, totalWeight: 0 };
}

/**
 * Summarizes raw feedback index rows for a single faculty member.
 * Pure function: never throws, returns structured object.
 *
 * @param {Array<object>} rows - rows from app.plan_feedback_index for one faculty
 * @param {object} [cfg] - planning configuration
 * @param {number} [cfg.feedback_scale_max=5]
 * @param {object} [cfg.feedback_bands]
 * @param {number} [cfg.feedback_terms_default=6]
 * @param {number} [termsLimit] - override terms array limit
 * @returns {object}
 */
function summarize(rows = [], cfg = {}, termsLimit) {
  const scaleMax = cfg.feedback_scale_max || 5;
  const goodRatio = cfg.feedback_bands?.good !== undefined ? cfg.feedback_bands.good : 0.8;
  const okRatio = cfg.feedback_bands?.ok !== undefined ? cfg.feedback_bands.ok : 0.7;
  const maxTerms = termsLimit || cfg.feedback_terms_default || 6;

  if (!rows || rows.length === 0) {
    return {
      overall: null,
      latest: null,
      trend: null,
      band: null,
      terms: [],
      by_course: [],
    };
  }

  // 1. Overall stats
  const distinctTerms = new Set();
  const distinctCourses = new Set();
  const overallItems = [];
  let totalOverallResponses = 0;

  for (const r of rows) {
    if (r.term) distinctTerms.add(r.term);
    if (r.course_code) distinctCourses.add(r.course_code);
    if (r.responses) totalOverallResponses += Number(r.responses);

    if (r.instructor_avg !== null && r.instructor_avg !== undefined) {
      overallItems.push({
        val: Number(r.instructor_avg),
        weight: Number(r.responses || 0),
      });
    }
  }

  const overallAvgRes = weightedAverage(overallItems);
  const overallAvg = overallAvgRes.avg;

  const overall = {
    avg: overallAvg,
    responses: totalOverallResponses,
    terms: distinctTerms.size,
    courses: distinctCourses.size,
  };

  // 2. Band computation
  let band = null;
  if (overallAvg !== null) {
    const ratio = overallAvg / scaleMax;
    if (ratio >= goodRatio) {
      band = 'GOOD';
    } else if (ratio >= okRatio) {
      band = 'OK';
    } else {
      band = 'LOW';
    }
  }

  // 3. Group by term (keyed by term string, preserving max term_sort)
  const termMap = new Map();
  for (const r of rows) {
    const t = r.term || 'Unknown';
    if (!termMap.has(t)) {
      termMap.set(t, {
        term: t,
        term_sort: Number(r.term_sort) || 0,
        items: [],
        totalResponses: 0,
        courses: [],
      });
    }
    const entry = termMap.get(t);
    if (r.term_sort && r.term_sort > entry.term_sort) {
      entry.term_sort = Number(r.term_sort);
    }
    if (r.responses) entry.totalResponses += Number(r.responses);

    if (r.instructor_avg !== null && r.instructor_avg !== undefined) {
      entry.items.push({
        val: Number(r.instructor_avg),
        weight: Number(r.responses || 0),
      });
    }

    entry.courses.push({
      course_offering: r.course_offering,
      course_code: r.course_code || null,
      role: r.slot,
      instructor_avg: r.instructor_avg !== null ? Number(Number(r.instructor_avg).toFixed(2)) : null,
      course_avg: r.course_avg !== null ? Number(Number(r.course_avg).toFixed(2)) : null,
      responses: r.responses !== null ? Number(r.responses) : null,
    });
  }

  const termSummaries = Array.from(termMap.values()).map(t => {
    const w = weightedAverage(t.items);
    return {
      term: t.term,
      term_sort: t.term_sort,
      avg: w.avg,
      responses: t.totalResponses,
      courses: t.courses,
    };
  });

  // Sort newest first by term_sort DESC
  termSummaries.sort((a, b) => b.term_sort - a.term_sort);

  // 4. Latest and Trend
  let latest = null;
  let trend = null;

  if (termSummaries.length > 0) {
    const top = termSummaries[0];
    latest = {
      term: top.term,
      avg: top.avg,
      responses: top.responses,
    };

    // For trend, compare top.avg with the previous term's avg
    const validTermsWithAvg = termSummaries.filter(t => t.avg !== null);
    if (validTermsWithAvg.length >= 2) {
      const currentAvg = validTermsWithAvg[0].avg;
      const prevAvg = validTermsWithAvg[1].avg;
      const diff = Number((currentAvg - prevAvg).toFixed(2));
      if (diff > 0.10) {
        trend = 'UP';
      } else if (diff < -0.10) {
        trend = 'DOWN';
      } else {
        trend = 'FLAT';
      }
    }
  }

  // Sliced terms array (limit to maxTerms, e.g. default 6)
  const slicedTerms = termSummaries.slice(0, maxTerms);

  // 5. Aggregate by course_code
  const courseMap = new Map();
  for (const r of rows) {
    if (!r.course_code) continue;
    const c = r.course_code;
    if (!courseMap.has(c)) {
      courseMap.set(c, {
        course_code: c,
        termsSet: new Set(),
        items: [],
        totalResponses: 0,
      });
    }
    const cEntry = courseMap.get(c);
    if (r.term) cEntry.termsSet.add(r.term);
    if (r.responses) cEntry.totalResponses += Number(r.responses);
    if (r.instructor_avg !== null && r.instructor_avg !== undefined) {
      cEntry.items.push({
        val: Number(r.instructor_avg),
        weight: Number(r.responses || 0),
      });
    }
  }

  const byCourse = Array.from(courseMap.values()).map(c => {
    const w = weightedAverage(c.items);
    return {
      course_code: c.course_code,
      terms: c.termsSet.size,
      avg: w.avg,
      responses: c.totalResponses,
    };
  });

  // Sort courses by responses desc
  byCourse.sort((a, b) => b.responses - a.responses);

  return {
    overall,
    latest,
    trend,
    band,
    terms: slicedTerms,
    by_course: byCourse,
  };
}

module.exports = {
  summarize,
  weightedAverage,
};
