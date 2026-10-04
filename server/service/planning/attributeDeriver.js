// server/service/planning/attributeDeriver.js
'use strict';

const { normalizeAttribute } = require('./normalizers');

const ATTRIBUTE_PRIORITY = ['Core', 'Capstone', 'Elective', 'Foundation Core', '-'];

/**
 * Collapses a list of attributes according to the CORE_WINS hierarchy.
 * @param {string[]} attrs - array of raw or normalized attribute strings
 * @returns {{ attribute: string, mixed: boolean }}
 */
function collapseAttributes(attrs) {
  if (!attrs || attrs.length === 0) {
    return { attribute: '-', mixed: false };
  }

  const normalizedList = attrs.map(a => normalizeAttribute(a));
  const distinctNonDash = Array.from(new Set(normalizedList.filter(a => a !== '-')));

  const mixed = distinctNonDash.length > 1;

  if (distinctNonDash.length === 0) {
    return { attribute: '-', mixed: false };
  }

  // Find highest priority attribute present
  for (const prio of ATTRIBUTE_PRIORITY) {
    if (distinctNonDash.includes(prio)) {
      return { attribute: prio, mixed };
    }
  }

  // Fallback to first non-dash
  return { attribute: distinctNonDash[0], mixed };
}

/**
 * Derives major_attribute, minor_attribute, and mixed flag from an array of source/attribute pairs.
 * Each item can be { source_type, attribute } or { t, a }.
 * @param {Array<{ source_type?: string, attribute?: string, t?: string, a?: string }>} rows
 * @returns {{ major_attribute: string, minor_attribute: string, mixed: boolean }}
 */
function deriveAttributes(rows) {
  if (!Array.isArray(rows) || rows.length === 0) {
    return { major_attribute: '-', minor_attribute: '-', mixed: false };
  }

  const majorAttrs = [];
  const minorAttrs = [];

  for (const r of rows) {
    if (!r) continue;
    const src = String(r.source_type || r.t || '').trim().toUpperCase();
    const attr = r.attribute !== undefined ? r.attribute : r.a;

    if (src === 'MAJOR' || src === 'SECONDARY_MAJOR') {
      majorAttrs.push(attr);
    } else if (src === 'MINOR') {
      minorAttrs.push(attr);
    }
  }

  const majorRes = collapseAttributes(majorAttrs);
  const minorRes = collapseAttributes(minorAttrs);

  return {
    major_attribute: majorRes.attribute,
    minor_attribute: minorRes.attribute,
    mixed: majorRes.mixed || minorRes.mixed,
  };
}

module.exports = {
  deriveAttributes,
  collapseAttributes,
};
