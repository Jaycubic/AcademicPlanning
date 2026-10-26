// server/service/planning/normalizers.js
'use strict';

/**
 * Normalizes raw semester string into canonical representation.
 * @param {string|null|undefined} raw
 * @returns {{ label: string, unit: 'SEM'|'TERM'|'SUMMER'|null, no: number|null, range: [number, number]|null }}
 */
function normalizeSemester(raw) {
  if (raw === null || raw === undefined) {
    return { label: '', unit: null, no: null, range: null };
  }

  const str = String(raw).trim().replace(/\s+/g, ' ');
  if (!str) {
    return { label: '', unit: null, no: null, range: null };
  }

  // Summer Term
  if (/^summer\s*term$/i.test(str)) {
    return { label: 'Summer Term', unit: 'SUMMER', no: null, range: null };
  }

  // Sem-1/2 or Sem 1/2 or Sem 3/4
  const semRangeMatch = str.match(/^sem(?:ester)?[\s-]*(\d+)\s*\/\s*(\d+)$/i);
  if (semRangeMatch) {
    const a = parseInt(semRangeMatch[1], 10);
    const b = parseInt(semRangeMatch[2], 10);
    // Keep Sem-1/2 style if input had hyphen or Sem 3/4 if input had space
    const sep = str.includes('-') ? '-' : ' ';
    return { label: `Sem${sep}${a}/${b}`, unit: 'SEM', no: null, range: [a, b] };
  }

  // Term range e.g. Term 1/2 or Term-1/2
  const termRangeMatch = str.match(/^term[\s-]*(\d+)\s*\/\s*(\d+)$/i);
  if (termRangeMatch) {
    const a = parseInt(termRangeMatch[1], 10);
    const b = parseInt(termRangeMatch[2], 10);
    return { label: `Term ${a}/${b}`, unit: 'TERM', no: null, range: [a, b] };
  }

  // Single Term e.g. 'Term-4' or 'Term 4' or 'term 4' -> canonical label 'Term 4'
  const termSingleMatch = str.match(/^term[\s-]*(\d+)$/i);
  if (termSingleMatch) {
    const no = parseInt(termSingleMatch[1], 10);
    return { label: `Term ${no}`, unit: 'TERM', no, range: null };
  }

  // Single Sem e.g. 'Sem-3' or 'Sem 3' -> canonical label 'Sem-3'
  const semSingleMatch = str.match(/^sem(?:ester)?[\s-]*(\d+)$/i);
  if (semSingleMatch) {
    const no = parseInt(semSingleMatch[1], 10);
    return { label: `Sem-${no}`, unit: 'SEM', no, range: null };
  }

  // Fallback: unrecognized format
  return { label: str, unit: null, no: null, range: null };
}

/**
 * Normalizes course attribute.
 * @param {string|null|undefined} raw
 * @returns {'Core'|'Elective'|'Foundation Core'|'Capstone'|'-'|string}
 */
function normalizeAttribute(raw) {
  if (raw === null || raw === undefined) {
    return '-';
  }

  const str = String(raw).trim();
  if (!str) {
    return '-';
  }

  const lower = str.toLowerCase().replace(/\s+/g, ' ');
  if (lower === '-' || lower === '--' || lower === 'na' || lower === 'n/a') {
    return '-';
  }

  if (lower === 'core') return 'Core';
  if (lower === 'elective') return 'Elective';
  if (lower === 'foundation core') return 'Foundation Core';
  if (lower === 'capstone') return 'Capstone';

  return str;
}

/**
 * Normalizes faculty name for matching (lowercase, titles stripped, sorted tokens).
 * @param {string|null|undefined} raw
 * @returns {string}
 */
function normalizeName(raw) {
  if (raw === null || raw === undefined) {
    return '';
  }

  let str = String(raw).trim().toLowerCase();
  if (!str || str === 'tbd') {
    return '';
  }

  // Strip titles (word boundaries)
  // prof., prof, dr., dr, mr., mr, mrs., mrs, ms., ms, professor
  str = str.replace(/\b(prof\.|prof|dr\.|dr|mr\.|mr|mrs\.|mrs|ms\.|ms|professor)\b/gi, ' ');

  // Replace all non-letters with space
  str = str.replace(/[^a-z]/gi, ' ');

  // Tokenize, filter empty, sort alphabetically
  const tokens = str.split(/\s+/).filter(t => t.length > 0);
  tokens.sort();

  return tokens.join(' ');
}

/**
 * Splits joint faculty names into individual trimmed names.
 * @param {string|null|undefined} raw
 * @returns {string[]}
 */
function splitJointNames(raw) {
  if (raw === null || raw === undefined) {
    return [];
  }

  const str = String(raw).trim();
  if (!str) {
    return [];
  }

  // Split on '/', ' & ', ' and ', ';'
  const parts = str.split(/\s*\/\s*|\s+&\s+|\s+and\s+|;/i);
  return parts.map(p => p.trim()).filter(p => p.length > 0);
}

/**
 * Parses capacity input.
 * "30 - 50" -> 50 (upper bound) with approx: true; blank -> null.
 * @param {string|number|null|undefined} raw
 * @returns {{ capacity: number, value: number, approx: boolean }|null}
 */
function parseCapacity(raw) {
  if (raw === null || raw === undefined) {
    return null;
  }

  const str = String(raw).trim();
  if (!str) {
    return null;
  }

  if (str.includes('-')) {
    const parts = str.split('-').map(s => parseInt(s.trim(), 10)).filter(n => !isNaN(n));
    if (parts.length > 0) {
      const cap = Math.max(...parts);
      return {
        capacity: cap,
        value: cap,
        approx: true,
        valueOf() { return this.capacity; },
        toString() { return String(this.capacity); },
      };
    }
  }

  const val = parseInt(str, 10);
  if (isNaN(val)) {
    return null;
  }

  return {
    capacity: val,
    value: val,
    approx: false,
    valueOf() { return this.capacity; },
    toString() { return String(this.capacity); },
  };
}

/**
 * Parses credits input. Never throws; returns number or NaN.
 * @param {string|number|null|undefined} raw
 * @returns {number}
 */
function parseCredits(raw) {
  if (raw === null || raw === undefined || String(raw).trim() === '') {
    return NaN;
  }
  const val = parseFloat(String(raw).trim());
  return val;
}

/**
 * Normalizes department title (trims only, no re-casing).
 * @param {string|null|undefined} raw
 * @returns {string}
 */
function toTitleDept(raw) {
  if (raw === null || raw === undefined) {
    return '';
  }
  return String(raw).trim();
}

/**
 * Normalizes an academic area name (e.g. major, minor, annexure area):
 * - uppercase
 * - replaces '&' with ' AND '
 * - collapses consecutive whitespace
 * - trims
 * @param {string|null|undefined} raw
 * @returns {string}
 */
function normalizeAreaName(raw) {
  if (raw === null || raw === undefined) {
    return '';
  }
  let s = String(raw).toUpperCase().trim();
  if (!s) return '';
  s = s.replace(/&/g, ' AND ');
  s = s.replace(/\s+/g, ' ').trim();
  return s;
}

/**
 * Resolves and normalizes batch codes to canonical form:
 * - Uppercase, trimmed, removes internal whitespace.
 * - Resolves DES to BDES (e.g. 'DES2023' -> 'BDES2023', 'DES 2023' -> 'BDES2023').
 * - Handles compound batches like 'UGLE2027/DES2027' -> 'UGLE2027/BDES2027'.
 * - Preserves already canonical batches ('BDES2023' stays 'BDES2023').
 *
 * @param {string|null|undefined} raw
 * @returns {string}
 */
function normalizeBatch(raw) {
  if (raw === null || raw === undefined) {
    return '';
  }
  let s = String(raw).trim().toUpperCase();
  if (!s) return '';

  // Standardize slashes in compound batches (e.g. 'UGLE2027 / DES2027' -> 'UGLE2027/DES2027')
  s = s.replace(/\s*\/\s*/g, '/');

  // Replace B.DES or B DES with BDES (e.g. B.DES 2023 -> BDES2023)
  s = s.replace(/\bB\.?\s*DES\s*(\d{4})\b/g, 'BDES$1');

  // Replace standalone DES<year> with BDES<year>
  // Matches start of string or non-letter preceding DES (e.g. '/DES2023' or 'DES2023' or ' DES 2023')
  s = s.replace(/(^|[^A-Z])DES\s*(\d{4})\b/g, '$1BDES$2');

  return s.replace(/\s+/g, '');
}

/**
 * SQL snippet generator to normalize batch columns in Postgres:
 * Replaces standalone DES with BDES and removes spaces.
 *
 * @param {string} col - Column name or SQL expression
 * @returns {string}
 */
const normalizeBatchSql = (col) =>
  `REGEXP_REPLACE(REGEXP_REPLACE(UPPER(TRIM(COALESCE(${col}, ''))), '(^|[^A-Z])DES\\s*([0-9]{4})', '\\1BDES\\2', 'g'), '\\s+', '', 'g')`;

/**
 * Given a list of batches, returns an array containing both the canonical batch
 * and legacy/alias variations (e.g. BDES2023 -> [BDES2023, DES2023]).
 * This allows index-optimized SQL queries (`WHERE batch IN (...)`) to match rows
 * regardless of whether they were stored as DES or BDES.
 *
 * @param {string[]} batches
 * @returns {string[]}
 */
function expandBatchVariants(batches) {
  if (!Array.isArray(batches)) return [];
  const set = new Set();
  for (const b of batches) {
    if (!b) continue;
    const norm = normalizeBatch(b);
    if (!norm) continue;
    set.add(norm);
    if (norm.startsWith('BDES')) {
      set.add(norm.replace(/^BDES/, 'DES'));
    } else if (norm.includes('/BDES')) {
      set.add(norm.replace(/\/BDES/g, '/DES'));
    }
  }
  return Array.from(set);
}

module.exports = {
  normalizeSemester,
  normalizeAttribute,
  normalizeName,
  splitJointNames,
  parseCapacity,
  parseCredits,
  toTitleDept,
  normalizeAreaName,
  normalizeBatch,
  normalizeBatchSql,
  expandBatchVariants,
};
