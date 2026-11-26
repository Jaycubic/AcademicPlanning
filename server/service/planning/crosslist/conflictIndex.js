// server/service/planning/crosslist/conflictIndex.js
'use strict';

const { normalizeCourseCode, parseConflictCodes } = require('./ruleParser');
const { normalizeAreaName } = require('../normalizers');

/**
 * Normalizes an area / major / minor string for matching.
 */
function cleanScopeName(val) {
  if (!val) return '';
  return String(val)
    .replace(/Undeclared\s+(Major|Minor)/gi, '')
    .trim()
    .toUpperCase();
}

function expandMasterRulesForBatches(masterRules = [], targetBatches = []) {
  const targets = Array.from(new Set(targetBatches.filter(Boolean)));
  const targetUgBatches = targets.filter(batch => /^UG/i.test(String(batch).trim()));
  const expanded = new Map();

  const addRule = (batch, major, minor, courseCode, conflictCodes, baseRule = {}) => {
    const normCourse = normalizeCourseCode(courseCode);
    if (!normCourse) return;
    const cleanBatch = cleanScopeName(batch);
    const cleanMajor = cleanScopeName(major);
    const cleanMinor = cleanScopeName(minor);
    const key = [cleanBatch, cleanMajor, cleanMinor, normCourse].join('::');
    const validConflicts = parseConflictCodes(conflictCodes).filter(c => c && c !== normCourse);

    const existing = expanded.get(key);
    if (existing) {
      existing.conflict_codes = parseConflictCodes([...existing.conflict_codes, ...validConflicts]);
    } else {
      expanded.set(key, {
        ...baseRule,
        batch,
        major: major || null,
        minor: minor || null,
        course_code: normCourse,
        conflict_codes: validConflicts,
      });
    }
  };

  for (const rule of masterRules) {
    const sourceIsUg = /^UG/i.test(String(rule.batch || '').trim());
    const applicableBatches = sourceIsUg
      ? targetUgBatches
      : targets.filter(batch => cleanScopeName(batch) === cleanScopeName(rule.batch));

    const mainCode = normalizeCourseCode(rule.course_code);
    const conflicts = parseConflictCodes(rule.conflict_codes || rule.negative_prerequisites);

    for (const batch of applicableBatches) {
      // Forward direction: e.g. MKTG201 -> [ADBR201]
      addRule(batch, rule.major, rule.minor, mainCode, conflicts, rule);

      // Vice-versa direction: e.g. ADBR201 -> [MKTG201]
      if (mainCode) {
        for (const conflictCode of conflicts) {
          addRule(batch, rule.major, rule.minor, conflictCode, [mainCode], {
            ...rule,
            id: undefined,
          });
        }
      }
    }
  }

  return Array.from(expanded.values());
}

/**
 * Checks whether a cross-listing / negative rule applies to a given student.
 * Mirrors specializationAuditingController.js & Rule R4:
 * - Must match batch
 * - If major is specified, student's major OR secondary major must match
 * - If minor is specified, student's minor must match
 * - If both are blank, rule is batch-wide and applies to every student in the batch
 *
 * @param {object} rule - { batch, major, minor, status, ... }
 * @param {object} student - { batch, major, secondaryMajor, minor }
 * @returns {boolean}
 */
function appliesToStudent(rule, student) {
  if (!rule || !student) return false;

  // Inactive rules never apply
  if (rule.status && rule.status !== 'ACTIVE') {
    return false;
  }

  const ruleBatch = cleanScopeName(rule.batch);
  const studentBatch = cleanScopeName(student.batch);
  if (!ruleBatch || !studentBatch || ruleBatch !== studentBatch) {
    return false;
  }

  const ruleMajor = cleanScopeName(rule.major);
  const ruleMinor = cleanScopeName(rule.minor);

  // Both blank = batch-wide rule
  if (!ruleMajor && !ruleMinor) {
    return true;
  }

  const studentMajor = cleanScopeName(student.major);
  const studentSecMajor = cleanScopeName(student.secondaryMajor || student.secondary_major);
  const studentMinor = cleanScopeName(student.minor);

  const normRuleMajor = ruleMajor ? normalizeAreaName(ruleMajor) : '';
  const normRuleMinor = ruleMinor ? normalizeAreaName(ruleMinor) : '';

  const normStuMajor = studentMajor ? normalizeAreaName(studentMajor) : '';
  const normStuSecMajor = studentSecMajor ? normalizeAreaName(studentSecMajor) : '';
  const normStuMinor = studentMinor ? normalizeAreaName(studentMinor) : '';

  let majorMatches = true;
  if (normRuleMajor) {
    majorMatches = (normStuMajor === normRuleMajor) || (normStuSecMajor === normRuleMajor);
  }

  let minorMatches = true;
  if (normRuleMinor) {
    minorMatches = (normStuMinor === normRuleMinor);
  }

  if (normRuleMajor && normRuleMinor) {
    return majorMatches && minorMatches;
  }
  if (normRuleMajor) {
    return majorMatches;
  }
  if (normRuleMinor) {
    return minorMatches;
  }

  return true;
}

/**
 * Builds a conflict index from an array of cross-listing rules.
 * Pairs are bidirectional: (mainCourse <-> each conflictCode).
 * Per R4: Replacement <-> Replacement are NOT paired together.
 *
 * @param {Array<object>} rules - Array of plan_cross_listing_rule objects
 * @returns {object} Conflict index with query methods
 */
function buildIndex(rules = []) {
  // Map of ruleId -> parsed rule
  const parsedRules = [];

  // Map of batch -> array of rules
  const rulesByBatch = new Map();

  for (const rawRule of rules) {
    if (rawRule.status && rawRule.status !== 'ACTIVE') continue;

    const mainCode = normalizeCourseCode(rawRule.course_code);
    if (!mainCode) continue;

    const conflictCodes = parseConflictCodes(
      rawRule.conflict_codes || rawRule.negative_prerequisites
    ).filter(c => c !== mainCode); // self-conflict ignored

    const ruleObj = {
      id: rawRule.id,
      batch: cleanScopeName(rawRule.batch),
      major: cleanScopeName(rawRule.major),
      minor: cleanScopeName(rawRule.minor),
      course_code: mainCode,
      conflict_codes: conflictCodes,
      source: rawRule.source || 'MASTER',
      status: rawRule.status || 'ACTIVE',
      raw: rawRule,
    };

    parsedRules.push(ruleObj);

    if (!rulesByBatch.has(ruleObj.batch)) {
      rulesByBatch.set(ruleObj.batch, []);
    }
    rulesByBatch.get(ruleObj.batch).push(ruleObj);
  }

  /**
   * Builds bidirectional Map<courseCode, Set<conflictingCode>> for a specific student.
   * Reference implementation (no caching). Exposed so tests can prove the memoised version is identical.
   */
  function buildStudentConflictMapUncached(student) {
    const studentBatch = cleanScopeName(student?.batch);
    const candidateRules = rulesByBatch.get(studentBatch) || [];
    const conflictMap = new Map();

    const addPair = (a, b) => {
      if (!conflictMap.has(a)) conflictMap.set(a, new Set());
      if (!conflictMap.has(b)) conflictMap.set(b, new Set());
      conflictMap.get(a).add(b);
      conflictMap.get(b).add(a);
    };

    for (const rule of candidateRules) {
      if (appliesToStudent(rule, student)) {
        for (const conflictCode of rule.conflict_codes) {
          addPair(rule.course_code, conflictCode);
        }
      }
    }

    return conflictMap;
  }

  // The map depends ONLY on (batch, major, secondary major, minor). Thousands of students share a handful of
  // such scopes, so compute each distinct scope once. Callers treat the returned Map/Sets as read-only.
  const scopeCache = new Map();
  function buildStudentConflictMap(student) {
    const key = [
      cleanScopeName(student?.batch),
      cleanScopeName(student?.major),
      cleanScopeName(student?.secondaryMajor || student?.secondary_major),
      cleanScopeName(student?.minor),
    ].join('');
    let map = scopeCache.get(key);
    if (!map) {
      map = buildStudentConflictMapUncached(student);
      scopeCache.set(key, map);
    }
    return map;
  }

  /**
   * Finds all conflict pairs among a list of course codes for a given student.
   * @param {string[]|Set<string>} courseCodes
   * @param {object|Map<string, Set<string>>} studentOrConflictMap
   * @returns {Array<[string, string]>} Deduplicated pairs [codeA, codeB] with codeA < codeB
   */
  function findConflicts(courseCodes, studentOrConflictMap) {
    if (!courseCodes) return [];

    let conflictMap;
    if (studentOrConflictMap instanceof Map) {
      conflictMap = studentOrConflictMap;
    } else if (typeof studentOrConflictMap === 'object') {
      conflictMap = buildStudentConflictMap(studentOrConflictMap);
    } else {
      conflictMap = new Map();
    }

    const normalizedCodes = new Set();
    for (const code of courseCodes) {
      const norm = normalizeCourseCode(code);
      if (norm) normalizedCodes.add(norm);
    }

    const seenPairs = new Set();
    const conflicts = [];

    for (const code of normalizedCodes) {
      const opposing = conflictMap.get(code);
      if (!opposing) continue;

      for (const other of opposing) {
        if (normalizedCodes.has(other)) {
          const pairKey = code < other ? `${code}::${other}` : `${other}::${code}`;
          if (!seenPairs.has(pairKey)) {
            seenPairs.add(pairKey);
            const pair = code < other ? [code, other] : [other, code];
            conflicts.push(pair);
          }
        }
      }
    }

    return conflicts.sort((a, b) => (a[0] + a[1]).localeCompare(b[0] + b[1]));
  }

  return {
    parsedRules,
    rulesByBatch,
    buildStudentConflictMap,
    buildStudentConflictMapUncached,
    findConflicts,
  };
}

/**
 * Returns a human-readable explanation of the rule and its scope.
 * @param {object} rule
 * @returns {string}
 */
function explain(rule) {
  if (!rule) return '';
  const batch = rule.batch || 'All batches';
  const scopeParts = [`Batch: ${batch}`];
  if (rule.major) scopeParts.push(`Major: ${rule.major}`);
  if (rule.minor) scopeParts.push(`Minor: ${rule.minor}`);
  if (!rule.major && !rule.minor) scopeParts.push('Batch-wide');

  const mainCode = normalizeCourseCode(rule.course_code);
  const conflicts = parseConflictCodes(rule.conflict_codes || rule.negative_prerequisites).join(', ');

  return `[${scopeParts.join(', ')}] ${mainCode} conflicts with: ${conflicts || 'none'}`;
}

module.exports = {
  cleanScopeName,
  expandMasterRulesForBatches,
  appliesToStudent,
  buildIndex,
  explain,
};
