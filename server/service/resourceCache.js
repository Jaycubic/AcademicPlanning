// server/service/resourceCache.js
// Singleton in-memory cache for PDF templates and font buffers.
// Fonts and templates are read from disk ONCE and reused for every job,
// eliminating the biggest source of repeated I/O in the original controller.

'use strict';

const fs = require('fs');

// ---------------------------------------------------------------------------
// Degree → template file mapping (single source of truth, shared by
// controller validation AND the worker)
// ---------------------------------------------------------------------------
const DEGREE_TEMPLATES = {
  "Master of Business Administration (Communications Management)": '/opt/View/StudentTrackingSystem/server/controllers/MasterBACA.pdf',
  "Bachelor of Design":                                             '/opt/View/AcademicPlanning/server/controllers/BDES.pdf',
  "Master of Business Administration":                             '/opt/View/AcademicPlanning/server/controllers/MasterBA.pdf',
  "Bachelor of Arts":                                              '/opt/View/AcademicPlanning/server/controllers/BA.pdf',
  "Bachelor of Arts (Honours)":                                    '/opt/View/AcademicPlanning/server/controllers/BA_H.pdf',
  "Bachelor of Science":                                           '/opt/View/AcademicPlanning/server/controllers/Bsc.pdf',
  "Bachelor of Science (Honours)":                                 '/opt/View/AcademicPlanning/server/controllers/Bsc_H.pdf',
  "Bachelor of Business Administration":                           '/opt/View/AcademicPlanning/server/controllers/BBA.pdf',
  "Bachelor of Business Administration (Honours)":                 '/opt/View/AcademicPlanning/server/controllers/BBA_H.pdf',
  "Bachelor of Business Administration (Communications Management)":          '/opt/View/AcademicPlanning/server/controllers/BBACA.pdf',
  "Bachelor of Business Administration (Communications Management) (Honours)": '/opt/View/AcademicPlanning/server/controllers/BBACA_H.pdf',
  "UnderGraduate":                                                 '/opt/View/AcademicPlanning/server/controllers/UG.pdf',
  "Postgraduate Diploma in Interdisciplinary Studies and Research":'/opt/View/AcademicPlanning/server/controllers/FSPP.pdf',
  "Post Graduate Program in Entrepreneurship and Innovation":      '/opt/View/AcademicPlanning/server/controllers/PGPEI.pdf',
};

// ---------------------------------------------------------------------------
// Font paths
// ---------------------------------------------------------------------------
const FONT_PATHS = {
  regular:    '/usr/share/fonts/truetype/msttcorefonts/Times_New_Roman.ttf',
  italic:     '/usr/share/fonts/truetype/msttcorefonts/Times_New_Roman_Italic.ttf',
  bold:       '/usr/share/fonts/truetype/msttcorefonts/Times_New_Roman_Bold.ttf',
  boldItalic: '/usr/share/fonts/truetype/msttcorefonts/Times_New_Roman_Bold_Italic.ttf',
};

// ---------------------------------------------------------------------------
// ResourceCache class
// ---------------------------------------------------------------------------
class ResourceCache {
  constructor() {
    /** @type {{ regular: Buffer, italic: Buffer, bold: Buffer, boldItalic: Buffer } | null} */
    this._fonts = null;

    /** @type {Map<string, Buffer>} */
    this._templates = new Map();
  }

  /**
   * Returns all four font Buffers, loading from disk only on the first call.
   * @returns {{ regular: Buffer, italic: Buffer, bold: Buffer, boldItalic: Buffer }}
   */
  getFonts() {
    if (!this._fonts) {
      this._fonts = {
        regular:    fs.readFileSync(FONT_PATHS.regular),
        italic:     fs.readFileSync(FONT_PATHS.italic),
        bold:       fs.readFileSync(FONT_PATHS.bold),
        boldItalic: fs.readFileSync(FONT_PATHS.boldItalic),
      };
    }
    return this._fonts;
  }

  /**
   * Returns the raw PDF template Buffer for a given degree, loading from
   * disk only on the first call per degree.
   * Returns null if no template exists or the file is missing.
   *
   * @param {string} degree
   * @returns {Buffer | null}
   */
  getTemplate(degree) {
    if (this._templates.has(degree)) {
      return this._templates.get(degree);
    }
    const templatePath = DEGREE_TEMPLATES[degree];
    if (!templatePath || !fs.existsSync(templatePath)) {
      return null;
    }
    const bytes = fs.readFileSync(templatePath);
    this._templates.set(degree, bytes);
    return bytes;
  }

  /**
   * Pre-warms fonts and all available templates into memory.
   * Call this once at worker startup to avoid cold-start latency on the
   * first real job.
   */
  preWarm() {
    this.getFonts();
    for (const degree of Object.keys(DEGREE_TEMPLATES)) {
      this.getTemplate(degree); // silently skips missing files
    }
    console.info('[ResourceCache] Pre-warm complete.');
  }

  /** Clears cached data (useful in tests). */
  clear() {
    this._fonts = null;
    this._templates.clear();
  }
}

// Export a singleton so every require() call shares the same cached data.
module.exports = {
  cache: new ResourceCache(),
  DEGREE_TEMPLATES,
};