'use strict';

function parseSportsTerm(value) {
  const match = String(value ?? '').trim().match(/^(?:term[\s-]*)?(\d+(?:\.\d+)?)$/i);
  if (!match) return null;

  const term = Number(match[1]);
  return Number.isInteger(term) && term > 0 ? term : null;
}

module.exports = { parseSportsTerm };
