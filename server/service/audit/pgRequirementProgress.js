'use strict';
// Progress toward two PG requirements that count courses rather than name them:
//   Liberal Education: a credit total (10 for PGB and PGC).
//   Sports: a number of passed sports courses (4 for PGB/PGC, 2 for MSC/PGPEI).
// Courses a student is enrolled in (no grade yet) count toward the requirement, so a student
// is flagged only when even passing every enrolled course would leave them short.

const LIBERAL_ED_REQUIRED_CREDITS = { PGB: 10, PGC: 10 };

const clean = (code) => String(code || '').replace(/#/g, '').trim().toUpperCase();
const resultOf = (r) => {
  const g = r.grade_result == null ? '' : String(r.grade_result).trim().toLowerCase();
  if (g === 'pass') return 'pass';
  if (g === 'fail') return 'fail';
  return g === '' || g === 'enrolled' ? 'enrolled' : 'other';
};
const RANK = { pass: 3, enrolled: 2, fail: 1, other: 0 };

// Batch "PGB2025" with academic year "2026-2027" (or 2026-27, 2026–27) is past its first year.
function isFinalYear(batch, academicYear) {
  const start = Number((String(batch).match(/(20\d{2})/) || [])[1]);
  const selected = Number(String(academicYear).replace(/[–—]/g, '-').split('-')[0]);
  return Number.isFinite(start) && Number.isFinite(selected) && selected > start;
}

function requiredLiberalEdCredits(batch) {
  return LIBERAL_ED_REQUIRED_CREDITS[String(batch).slice(0, 3).toUpperCase()] || null;
}

// rows: Liberal Education rows from pg_degree_progress_audit.
// finalYear false: only failed courses are flagged (the credit total is not due yet).
function liberalEdShortfalls(rows, { requiredCredits, finalYear }) {
  const students = new Map();
  for (const r of rows) {
    const code = clean(r.course_code);
    if (!code) continue;
    let s = students.get(r.student_id);
    if (!s) students.set(r.student_id, (s = { name: r.student_name || '', courses: new Map() }));
    const result = resultOf(r);
    const prev = s.courses.get(code);
    if (!prev || RANK[result] > RANK[prev.result]) {
      s.courses.set(code, { result, credits: Number(r.credits_offered) || 0, letter: r.grade || 'F' });
    }
  }

  const flagged = [];
  for (const [student_id, s] of students) {
    let passed = 0;
    let enrolled = 0;
    const failed = [];
    for (const [code, c] of s.courses) {
      if (c.result === 'pass') passed += c.credits;
      else if (c.result === 'enrolled') enrolled += c.credits;
      else if (c.result === 'fail') failed.push(`${code} (${c.letter})`);
    }
    const gap = finalYear && requiredCredits ? requiredCredits - passed - enrolled : 0;
    const missing = gap > 0 ? [`${gap} credits (${passed} passed + ${enrolled} enrolled, ${requiredCredits} required)`] : [];
    if (missing.length || failed.length) {
      flagged.push({ student_id, student_name: s.name, missing_courses: missing, failed_courses: failed.sort() });
    }
  }
  return flagged;
}

// audits: sports rows; roster: active students. Counting matches the existing engine (one per passed row).
function sportsShortfalls(audits, roster, { requiredPasses }) {
  const students = new Map(roster.map((s) => [s.student_id, { name: s.student_name || '', passed: 0, enrolled: [] }]));
  for (const r of audits) {
    const s = students.get(r.student_id);
    if (!s) continue;
    const result = resultOf(r);
    if (result === 'pass') s.passed += 1;
    else if (result === 'enrolled') s.enrolled.push(clean(r.course_code));
  }

  const flagged = [];
  for (const [student_id, s] of students) {
    const needed = requiredPasses - s.passed - s.enrolled.length;
    if (needed <= 0) continue;
    const parts = [`Shortfall: ${s.passed}/${requiredPasses} Sports Completed`];
    if (s.enrolled.length) parts.push(`${s.enrolled.length} enrolled (${s.enrolled.join(', ')})`);
    parts.push(`${needed} still needed`);
    flagged.push({ student_id, student_name: s.name, shortfall_details: parts.join(', '), count_passed: s.passed });
  }
  return flagged;
}

module.exports = { liberalEdShortfalls, sportsShortfalls, isFinalYear, requiredLiberalEdCredits, LIBERAL_ED_REQUIRED_CREDITS };
