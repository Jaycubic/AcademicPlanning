// server/service/planning/sectionLetters.js
'use strict';

/**
 * Returns the section letter token for a given 0-based index.
 * 0 -> 'A' ... 25 -> 'Z'
 * 26 -> 'AA' ... 51 -> 'ZZ'
 * 52 -> 'AAA' ...
 * @param {number} index - 0-based index
 * @returns {string}
 */
function lettersFor(index) {
  if (typeof index !== 'number' || index < 0 || !Number.isInteger(index)) {
    throw new Error(`Invalid index for lettersFor: ${index}`);
  }
  const charCode = 65 + (index % 26);
  const letter = String.fromCharCode(charCode);
  const count = Math.floor(index / 26) + 1;
  return letter.repeat(count);
}

/**
 * Merges an array of letter strings into a single string.
 * e.g. ['M', 'N', 'AA', 'BB'] -> 'MNAABB'
 * @param {string[]} arr
 * @returns {string}
 */
function mergeLetters(arr) {
  if (!Array.isArray(arr)) {
    return '';
  }
  return arr.join('');
}

/**
 * Reads section coding master rows. If >= 26 distinct single letters, returns the array of letters, else null.
 * @param {object} [SectionCodingModel] - Sequelize SectionCoding model
 * @returns {Promise<string[]|null>}
 */
async function loadLetterSource(SectionCodingModel) {
  if (!SectionCodingModel || typeof SectionCodingModel.findAll !== 'function') {
    return null;
  }

  try {
    const rows = await SectionCodingModel.findAll({
      order: [['id', 'ASC']],
      attributes: ['code', 'section_alphabet'],
      raw: true,
    });

    if (!rows || rows.length < 26) {
      return null;
    }

    const letters = rows.map(r => String(r.section_alphabet || r.code || '').trim()).filter(Boolean);
    const distinctSingleLetters = new Set(letters.filter(l => l.length === 1 && /^[A-Z]$/i.test(l)));

    if (distinctSingleLetters.size >= 26) {
      return letters;
    }
    return null;
  } catch (err) {
    console.error('Failed to load letter source from SectionCoding:', err.message);
    return null;
  }
}

module.exports = {
  lettersFor,
  mergeLetters,
  loadLetterSource,
};
