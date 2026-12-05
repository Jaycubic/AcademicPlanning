'use strict';
// Mandatory-course audits fed by an Annexure cache (PG Value Added and Capstone).
// The cache stores academic_year "2026-27" and semester "Term 5"; the console sends "2026-2027" and
// "Term-5". Term numbers run across the whole programme, so every earlier term is still due.

const clean = (code) => String(code || '').replace(/#/g, '').trim().toUpperCase();
const startYear = (academicYear) => Number((String(academicYear || '').match(/20\d{2}/) || [])[0]) || null;
const termNumber = (term) => Number((String(term || '').match(/\d+/) || [])[0]) || null;

// Courses listed for terms up to and including the selected one.
function dueCourses(cacheRows, { academicYear, period }) {
  const year = startYear(academicYear);
  const term = termNumber(period);
  if (!year || !term) return [];
  const due = new Set();
  for (const row of cacheRows) {
    const rowYear = startYear(row.academic_year);
    const rowTerm = termNumber(row.semester);
    if (!rowYear || !rowTerm || rowYear > year || rowTerm > term) continue;
    for (const c of row.mandatory_courses || []) if (clean(c)) due.add(clean(c));
  }
  return [...due];
}

// Prepares the engine input:
//  - "X/Y" in the Annexure means either course, so rows for X or Y are renamed to "X/Y";
//  - a due course with no row for any student in the batch is a data gap (not offered or not yet
//    loaded), so it is returned in notRecorded instead of being counted against every student.
function matchMandates(due, records) {
  const alias = new Map();
  for (const mandate of due) for (const part of mandate.split('/')) alias.set(clean(part), mandate);
  const seen = new Set();
  const renamed = records.map((r) => {
    const code = clean(r.course_code);
    const mandate = alias.get(code);
    if (mandate) seen.add(mandate);
    return { ...r, course_code: mandate || code };
  });
  return {
    records: renamed,
    mandates: due.filter((m) => seen.has(m)),
    notRecorded: due.filter((m) => !seen.has(m)),
  };
}

module.exports = { dueCourses, matchMandates };
