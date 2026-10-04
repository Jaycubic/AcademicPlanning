// server/service/planning/semesterParser.js
'use strict';

const { normalizeSemester } = require('./normalizers');

/**
 * Parses raw semester label into structured components.
 * Alias to normalizeSemester.
 * @param {string|null|undefined} raw
 * @returns {{ label: string, unit: 'SEM'|'TERM'|'SUMMER'|null, no: number|null, range: [number, number]|null }}
 */
function parseSemester(raw) {
  return normalizeSemester(raw);
}

module.exports = {
  parseSemester,
  normalizeSemester,
};
