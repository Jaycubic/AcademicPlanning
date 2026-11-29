'use strict';
// Strict Major / Minor / Batch scoping for negative-prerequisite rules.
//
//   major only        -> every student of that major (whatever their minor)
//   minor only        -> every student of that minor (whatever their major)
//   major AND minor   -> only students holding BOTH
//   neither           -> INVALID record: applies to nobody (ignored everywhere)
//
// The database stores "not set" as '' (empty string), never NULL, so every comparison goes through scopeValue().

const UNDECLARED = /Undeclared (Major|Minor)/gi;

/** Trim, collapse whitespace, drop "Undeclared ..." placeholders; blank -> null. Case is preserved (exact match). */
function scopeValue(v) {
  if (v === null || v === undefined) return null;
  const s = String(v).replace(UNDECLARED, '').replace(/\s+/g, ' ').trim();
  return s === '' ? null : s;
}

/** True when the rule applies to a student holding (studentMajor, studentMinor). */
function ruleAppliesToStudent(rule, studentMajor, studentMinor) {
  const rMajor = scopeValue(rule.major);
  const rMinor = scopeValue(rule.minor);
  if (rMajor === null && rMinor === null) return false; // invalid rule: must name a major, a minor, or both
  if (rMajor !== null && rMajor !== scopeValue(studentMajor)) return false;
  if (rMinor !== null && rMinor !== scopeValue(studentMinor)) return false;
  return true;
}

/** Exact batch-code match (UGLE2023 is not UGLE2024, nor a prefix/substring of it). */
function batchMatches(ruleBatch, batch) {
  const a = scopeValue(ruleBatch);
  const b = scopeValue(batch);
  return a !== null && a === b;
}

function sameList(a, b) {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

function push(list, entry, scopeKey) {
  const exists = list.some((e) => e[scopeKey] === entry[scopeKey] && sameList(e.replacements, entry.replacements));
  if (!exists) list.push(entry);
}

/**
 * Record one rule (forward and reverse substitution) in the major / minor lookup maps handed to the audit engines.
 *   majorNegMap[major][code]  = [{ minor|null, replacements }]
 *   minorNegMap[minor][code]  = [{ major|null, replacements }]
 * A rule with neither major nor minor is ignored (same as before).
 */
function addNegativeRule(maps, { major, minor, mainCourse, replacements }) {
  if (!mainCourse || !replacements || !replacements.length) return;
  const mj = scopeValue(major);
  const mn = scopeValue(minor);

  if (mj) {
    const m = (maps.majorNegMap[mj] = maps.majorNegMap[mj] || {});
    push((m[mainCourse] = m[mainCourse] || []), { minor: mn, replacements }, 'minor');
    for (const rep of replacements) {
      push((m[rep] = m[rep] || []), { minor: mn, replacements: [mainCourse] }, 'minor');
    }
  }
  if (mn) {
    const m = (maps.minorNegMap[mn] = maps.minorNegMap[mn] || {});
    push((m[mainCourse] = m[mainCourse] || []), { major: mj, replacements }, 'major');
    for (const rep of replacements) {
      push((m[rep] = m[rep] || []), { major: mj, replacements: [mainCourse] }, 'major');
    }
  }
}

/**
 * Clashes ("completed both A and B") a student has under the negative-prerequisite rules that apply to them.
 * `courses` is a Set of upper-case course codes the student passed or is enrolled in. Rules are scoped strictly
 * by major/minor (ruleAppliesToStudent); every rule is kept, so several rules for one course never overwrite
 * each other. Each clash is reported once, as "A and B" (codes sorted).
 */
function findNegativeClashes(courses, rules, studentMajor, studentMinor) {
  const clashes = [];
  for (const r of rules) {
    if (!r.course_code || !r.negative_prerequisites) continue;
    if (!ruleAppliesToStudent(r, studentMajor, studentMinor)) continue;
    const main = String(r.course_code).trim().toUpperCase();
    if (!courses.has(main)) continue;
    const others = String(r.negative_prerequisites).toUpperCase().split(/[,/]/).map((c) => c.trim()).filter(Boolean);
    for (const other of others) {
      if (!courses.has(other)) continue;
      const name = [main, other].sort().join(' and ');
      if (!clashes.includes(name)) clashes.push(name);
    }
  }
  return clashes;
}

module.exports = { scopeValue, ruleAppliesToStudent, batchMatches, addNegativeRule, findNegativeClashes };
