'use strict';
// Reconciles a manual Excel academic plan with the Annexure. The Annexure is the authority: wherever the Excel disagrees
// with it, the Excel row is FLAGGED. Pure functions only (no database, no Excel library) so they are easy to test; the
// script server/scripts/planning/reconcileExcelPlan.js feeds them.

const CORE_ATTRIBUTES = ['CORE', 'CAPSTONE', 'FOUNDATION CORE'];

const V = Object.freeze({
  OK: 'OK',
  AT_BOUNDARY: 'OK_AT_SECTION_BOUNDARY',
  PENDING_STUDENTS: 'PENDING_NO_STUDENTS_YET',
  EXCEL_NOT_IN_ANNEXURE: 'EXCEL_FLAG_NOT_IN_ANNEXURE',
  EXCEL_SEMESTER: 'EXCEL_FLAG_SEMESTER',
  EXCEL_ATTRIBUTE: 'EXCEL_FLAG_CORE_VS_ELECTIVE',
  EXCEL_CREDITS: 'EXCEL_FLAG_CREDITS',
  EXCEL_MORE_SECTIONS: 'EXCEL_FLAG_MORE_SECTIONS_THAN_NEEDED',
  EXCEL_FEWER_SECTIONS: 'EXCEL_FLAG_FEWER_SECTIONS_THAN_NEEDED',
  ANNEXURE_NOT_IN_EXCEL: 'ANNEXURE_CORE_MISSING_FROM_EXCEL',
});

/** 'Sem 3' / 'sem-3' -> 'Sem-3'; 'Term 1' -> 'Term-1'; anything else (e.g. 'Sem 1/2') is trimmed and kept. */
function normSemester(value) {
  const s = String(value ?? '').trim();
  const m = s.match(/^(sem|semester|term)[\s-]*(\d+)$/i);
  if (!m) return s;
  const kind = m[1].toLowerCase() === 'term' ? 'Term' : 'Sem';
  return `${kind}-${m[2]}`;
}

/**
 * Does an Annexure semester label cover an (already normalised) Excel semester? Plain labels must match exactly. A
 * combined label "Sem a/b" (the Annexure writes the whole first year as "Sem 1/2", also "Sem-1/2" / "Sem- 1/2") covers
 * Sem-a and Sem-b, and "Sem 1/2" additionally covers Term-1..Term-4, which is how the Excel plans the first year.
 */
function semesterCovers(annexureLabel, excelSemester) {
  const label = String(annexureLabel ?? '').trim();
  const combined = label.replace(/\s+/g, '').match(/^sem-?(\d+)\/(\d+)$/i);
  if (combined) {
    const [a, b] = [Number(combined[1]), Number(combined[2])];
    if (excelSemester === `Sem-${a}` || excelSemester === `Sem-${b}`) return true;
    const term = excelSemester.match(/^Term-(\d+)$/);
    return Boolean(term) && a === 1 && b === 2 && Number(term[1]) >= 1 && Number(term[1]) <= 4;
  }
  return normSemester(label) === excelSemester;
}

/** 40 -> 40, '30 - 50' -> 50 (upper bound), blank -> 0. */
function parseCapacity(value) {
  const numbers = (String(value ?? '').match(/\d+/g) || []).map(Number);
  return numbers.length ? Math.max(...numbers) : 0;
}

const isCoreAttribute = (attribute) => CORE_ATTRIBUTES.includes(String(attribute ?? '').trim().toUpperCase());
const excelIsCore = (x) => [...(x.tags?.major || []), ...(x.tags?.minor || [])].some(t => String(t).trim().toLowerCase() === 'core');
const num = (v) => { const n = parseFloat(String(v ?? '').replace(/[^\d.]/g, '')); return Number.isFinite(n) ? n : null; };

/**
 * Classify one Excel offering (batch + semester + course) against the Annexure rows for that batch and course.
 *   x   : { batch, semester, course, title, credits, sections, capacity, tags: { major: [], minor: [] } }
 *   ann : Annexure rows for (batch, course) of that academic year
 *   headcount : system core headcount for the offering, or null when there is no cycle for the year
 */
function classifyExcelOffering(x, ann, headcount) {
  if (!ann || ann.length === 0) {
    return { verdict: V.EXCEL_NOT_IN_ANNEXURE, reason: `The Annexure has no row for ${x.course} in ${x.batch} this academic year. The Annexure wins: the Excel row is flagged.` };
  }

  const sem = normSemester(x.semester);
  const inSemester = ann.filter(a => semesterCovers(a.semester, sem));
  if (inSemester.length === 0) {
    const where = [...new Set(ann.map(a => normSemester(a.semester)))].join(', ');
    return { verdict: V.EXCEL_SEMESTER, reason: `The Annexure places ${x.course} for ${x.batch} in ${where}; the Excel runs it in ${sem}. The Annexure wins.` };
  }

  const annexureCore = inSemester.some(a => isCoreAttribute(a.attribute));
  const xlCore = excelIsCore(x);
  if (annexureCore !== xlCore) {
    return {
      verdict: V.EXCEL_ATTRIBUTE,
      reason: `The Annexure has ${x.course} as ${annexureCore ? 'core' : 'an elective'} for ${x.batch} ${sem}; the Excel has it as ${xlCore ? 'core' : 'an elective'}. The Annexure wins.`,
    };
  }

  const annexureCredits = num(inSemester[0].credits);
  const excelCredits = num(x.credits);
  if (annexureCredits !== null && excelCredits !== null && annexureCredits !== excelCredits) {
    return { verdict: V.EXCEL_CREDITS, reason: `Credits: Annexure ${annexureCredits}, Excel ${excelCredits}. The Annexure wins.` };
  }

  if (!annexureCore || headcount === null || headcount === undefined) return { verdict: V.OK, reason: '' };

  if (headcount === 0) {
    return { verdict: V.PENDING_STUDENTS, reason: `Core in the Annexure, but no student in ${x.batch} holds the matching major/minor yet, so the system allocates nobody. Resolves when majors/minors are declared and imported.` };
  }

  const capacity = x.capacity > 0 ? x.capacity : 40;
  const needed = Math.ceil(headcount / capacity);
  if (needed === x.sections) return { verdict: V.OK, reason: '' };
  const remainder = headcount % capacity;
  if (Math.abs(needed - x.sections) === 1 && (remainder <= 2 || remainder >= capacity - 2)) {
    return { verdict: V.AT_BOUNDARY, reason: `Headcount ${headcount} is within 2 students of a section boundary at capacity ${capacity}.` };
  }
  if (needed < x.sections) {
    return { verdict: V.EXCEL_MORE_SECTIONS, reason: `Headcount ${headcount} needs ${needed} section(s) at capacity ${capacity}; the Excel plans ${x.sections}.` };
  }
  return { verdict: V.EXCEL_FEWER_SECTIONS, reason: `Headcount ${headcount} needs ${needed} section(s) at capacity ${capacity}; the Excel plans only ${x.sections}.` };
}

/**
 * Annexure core offerings that have students but are absent from the Excel plan (the other direction).
 *   annexureRows : { batch, semester, course_code, attribute }[]
 *   excelKeys    : Set of 'BATCH|Sem-N|COURSE'
 *   headcounts   : { 'BATCH|Sem-N|COURSE': core headcount }
 */
function annexureMissingFromExcel(annexureRows, excelKeys, headcounts) {
  const excelSemesters = new Map(); // 'BATCH|COURSE' -> Excel semesters planned for it
  for (const key of excelKeys) {
    const [batch, semester, course] = key.split('|');
    const k = `${batch}|${course}`;
    (excelSemesters.get(k) || excelSemesters.set(k, []).get(k)).push(semester);
  }
  const seen = new Set();
  const out = [];
  for (const a of annexureRows) {
    if (!isCoreAttribute(a.attribute)) continue;
    const semester = normSemester(a.semester);
    const key = `${a.batch}|${semester}|${a.course_code}`;
    if (seen.has(key)) continue;
    const planned = excelSemesters.get(`${a.batch}|${a.course_code}`) || [];
    if (planned.some(s => semesterCovers(a.semester, s))) continue;
    const headcount = headcounts[key] || 0;
    if (headcount <= 0) continue;
    seen.add(key);
    out.push({ batch: a.batch, semester, course_code: a.course_code, headcount });
  }
  return out;
}

module.exports = { V, normSemester, semesterCovers, parseCapacity, classifyExcelOffering, annexureMissingFromExcel };
