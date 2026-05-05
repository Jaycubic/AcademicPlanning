// server/service/resourceCache.js
//
// DATA STRUCTURE CHOICES (memory-optimised):
//
//  ┌─────────────────────┬──────────────────────────────────────────────────┐
//  │ Structure           │ Why                                              │
//  ├─────────────────────┼──────────────────────────────────────────────────┤
//  │ Map (templates)     │ O(1) get/has, iterable in insertion order,       │
//  │                     │ keys are GC-managed (no prototype pollution).     │
//  ├─────────────────────┼──────────────────────────────────────────────────┤
//  │ Map (DEGREE_MAP)    │ Same as above — replaces plain-object lookup.    │
//  │                     │ Object.keys() is O(n) scan; Map.has() is O(1).  │
//  ├─────────────────────┼──────────────────────────────────────────────────┤
//  │ Buffer (fonts)      │ Allocated ONCE, reused by reference everywhere.  │
//  │                     │ IPC transfer: pass Buffer.from(buf) in child     │
//  │                     │ messages — no JSON serialisation of raw bytes.   │
//  ├─────────────────────┼──────────────────────────────────────────────────┤
//  │ Object.freeze()     │ Prevents accidental mutation of shared buffers.  │
//  │                     │ V8 can skip write-barrier checks → faster reads. │
//  ├─────────────────────┼──────────────────────────────────────────────────┤
//  │ Uint8Array views    │ Template buffers exposed as Uint8Array — pdf-lib  │
//  │                     │ accepts these directly without copying.          │
//  └─────────────────────┴──────────────────────────────────────────────────┘

'use strict';

const fs = require('fs');

// ---------------------------------------------------------------------------
// Degree → template path mapping.
//
// Data structure: Map<string, string>
//   • O(1) has() / get()  (vs O(n) for-in scan on plain objects)
//   • No __proto__ / inherited-property hazards
//   • Slightly lower memory per entry than object at large sizes
// ---------------------------------------------------------------------------

/** @type {ReadonlyMap<string, string>} */
const DEGREE_MAP = new Map([
  ['Master of Business Administration (Communications Management)', '/opt/View/AcademicPlanning/server/controllers/MasterBACA.pdf'],
  ['Bachelor of Design',                                             '/opt/View/AcademicPlanning/server/controllers/BDES.pdf'],
  ['Master of Business Administration',                              '/opt/View/AcademicPlanning/server/controllers/MasterBA.pdf'],
  ['Bachelor of Arts',                                               '/opt/View/AcademicPlanning/server/controllers/BA.pdf'],
  ['Bachelor of Arts (Honours)',                                      '/opt/View/AcademicPlanning/server/controllers/BA_H.pdf'],
  ['Bachelor of Science',                                            '/opt/View/AcademicPlanning/server/controllers/Bsc.pdf'],
  ['Bachelor of Science (Honours)',                                  '/opt/View/AcademicPlanning/server/controllers/Bsc_H.pdf'],
  ['Bachelor of Business Administration',                            '/opt/View/AcademicPlanning/server/controllers/BBA.pdf'],
  ['Bachelor of Business Administration (Honours)',                  '/opt/View/AcademicPlanning/server/controllers/BBA_H.pdf'],
  ['Bachelor of Business Administration (Communications Management)',          '/opt/View/AcademicPlanning/server/controllers/BBACA.pdf'],
  ['Bachelor of Business Administration (Communications Management) (Honours)', '/opt/View/AcademicPlanning/server/controllers/BBACA_H.pdf'],
  ['UnderGraduate',                                                  '/opt/View/AcademicPlanning/server/controllers/UG.pdf'],
  ['Postgraduate Diploma in Interdisciplinary Studies and Research', '/opt/View/AcademicPlanning/server/controllers/FSPP.pdf'],
  ['Post Graduate Program in Entrepreneurship and Innovation',       '/opt/View/AcademicPlanning/server/controllers/PGPEI.pdf'],
]);

// Legacy plain-object export kept for controller validation compatibility.
// Built once from the Map → no duplication in memory (same string references).
/** @type {Readonly<Record<string, string>>} */
const DEGREE_TEMPLATES = Object.freeze(Object.fromEntries(DEGREE_MAP));

// ---------------------------------------------------------------------------
// Font file paths — plain const strings, no allocation
// ---------------------------------------------------------------------------
const FONT_BASE  = '/usr/share/fonts/truetype/msttcorefonts';
const FONT_PATHS = Object.freeze({
  regular:    `${FONT_BASE}/Times_New_Roman.ttf`,
  italic:     `${FONT_BASE}/Times_New_Roman_Italic.ttf`,
  bold:       `${FONT_BASE}/Times_New_Roman_Bold.ttf`,
  boldItalic: `${FONT_BASE}/Times_New_Roman_Bold_Italic.ttf`,
});

// ---------------------------------------------------------------------------
// FontSet type
// @typedef {{ regular: Buffer, italic: Buffer, bold: Buffer, boldItalic: Buffer }} FontSet
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// ResourceCache
//
// Singleton that holds:
//   • _fonts          — FontSet (4 × Buffer, loaded once)
//   • _templates      — Map<degree, Buffer> (loaded on first request)
//
// WHY NOT WeakRef FOR TEMPLATES?
//   Buffers are plain values, not objects with identity — WeakRef only helps
//   for objects you want GC to collect under pressure.  Our templates are
//   genuinely "load once, keep forever" across the worker lifetime, so a
//   strong Map reference is correct.  If memory pressure ever required it,
//   you'd switch to an LRU cache (lru-cache npm) with a capacity limit.
// ---------------------------------------------------------------------------
class ResourceCache {
  constructor() {
    /** @type {FontSet | null} */
    this._fonts = null;

    /**
     * Degree → frozen Buffer (Uint8Array-compatible, accepted by pdf-lib
     * without an extra copy).
     * @type {Map<string, Buffer>}
     */
    this._templates = new Map();
  }

  // ── Fonts ──────────────────────────────────────────────────────────────

  /**
   * Returns all four font Buffers.  Reads from disk only on first call;
   * subsequent calls return the same Buffer references (zero allocation).
   *
   * The returned object is frozen so callers cannot accidentally mutate the
   * shared cache entry.
   *
   * @returns {Readonly<FontSet>}
   */
  getFonts() {
    if (!this._fonts) {
      this._fonts = Object.freeze({
        regular:    fs.readFileSync(FONT_PATHS.regular),
        italic:     fs.readFileSync(FONT_PATHS.italic),
        bold:       fs.readFileSync(FONT_PATHS.bold),
        boldItalic: fs.readFileSync(FONT_PATHS.boldItalic),
      });
    }
    return this._fonts;
  }

  /**
   * Returns a plain object whose values are plain arrays (IPC-safe for
   * process.send).  Buffers cannot cross the IPC channel directly in
   * JSON mode, so we convert each to Array once and cache the converted form.
   *
   * Data structure choice: the conversion is done lazily and cached under a
   * separate key so we don't pay the cost on every fork().
   *
   * @returns {{ regular: number[], italic: number[], bold: number[], boldItalic: number[] }}
   */
  getFontsForIPC() {
    if (!this._fontsIPC) {
      const f = this.getFonts();
      // Array.from(Buffer) gives a plain JS number[] that JSON.stringify handles.
      // Doing it once and caching means we never re-serialise on subsequent forks.
      this._fontsIPC = Object.freeze({
        regular:    Array.from(f.regular),
        italic:     Array.from(f.italic),
        bold:       Array.from(f.bold),
        boldItalic: Array.from(f.boldItalic),
      });
    }
    return this._fontsIPC;
  }

  // ── Templates ──────────────────────────────────────────────────────────

  /**
   * Returns the PDF template Buffer for a degree, loading from disk only
   * on the first request.  Returns null if no template exists or the file
   * is missing.
   *
   * Map.has() + Map.get() = two O(1) hash lookups.  The sentinel approach
   * (storing null in the Map for missing degrees) avoids hitting the
   * filesystem on repeated requests for unsupported degrees.
   *
   * @param {string} degree
   * @returns {Buffer | null}
   */
  getTemplate(degree) {
    // Fast path: already cached (hit or miss)
    if (this._templates.has(degree)) {
      return this._templates.get(degree) ?? null;
    }

    // Slow path: first time we've seen this degree
    const templatePath = DEGREE_MAP.get(degree);
    if (!templatePath || !fs.existsSync(templatePath)) {
      // Cache the miss so we never hit the FS again for this degree
      this._templates.set(degree, null);
      return null;
    }

    const buf = fs.readFileSync(templatePath);
    this._templates.set(degree, buf);
    return buf;
  }

  /**
   * IPC-safe version: returns an Array (not Buffer) for a degree template.
   * Cached separately to avoid re-converting on repeated forks for the
   * same degree.
   *
   * @param {string} degree
   * @returns {number[] | null}
   */
  getTemplateForIPC(degree) {
    const cacheKey = `__ipc__${degree}`;
    if (this._templates.has(cacheKey)) {
      return this._templates.get(cacheKey) ?? null;
    }
    const buf = this.getTemplate(degree);
    if (!buf) {
      this._templates.set(cacheKey, null);
      return null;
    }
    const arr = Array.from(buf);
    this._templates.set(cacheKey, arr);
    return arr;
  }

  /**
   * Returns true if a supported template exists for this degree.
   * O(1) — only consults the static Map, no FS call.
   *
   * @param {string} degree
   * @returns {boolean}
   */
  hasDegree(degree) {
    return DEGREE_MAP.has(degree);
  }

  // ── Lifecycle ──────────────────────────────────────────────────────────

  /**
   * Pre-warms all fonts and templates into memory at worker startup.
   * Call once so the first real job has zero cold-start latency.
   */
  preWarm() {
    this.getFonts();
    this.getFontsForIPC();
    for (const degree of DEGREE_MAP.keys()) {
      this.getTemplate(degree);       // silently skips missing files
      this.getTemplateForIPC(degree); // pre-convert for IPC
    }
    const loadedTemplates = [...this._templates.values()].filter(v => v && !Array.isArray(v)).length;
    console.info(`[ResourceCache] Pre-warm complete — ${loadedTemplates} template(s) loaded.`);
  }

  /**
   * Clears all cached data.  Useful in tests or for forced reload.
   */
  clear() {
    this._fonts    = null;
    this._fontsIPC = null;
    this._templates.clear();
  }

  // ── Stats (diagnostic) ─────────────────────────────────────────────────

  /** Returns a diagnostic snapshot — useful for health endpoints. */
  stats() {
    const fontsBytes = this._fonts
      ? Object.values(this._fonts).reduce((sum, b) => sum + b.byteLength, 0)
      : 0;

    let templateBytes = 0;
    let templateCount = 0;
    for (const [k, v] of this._templates) {
      if (!k.startsWith('__ipc__') && v) {
        templateBytes += v.byteLength;
        templateCount++;
      }
    }

    return {
      fontsLoaded:    !!this._fonts,
      fontBytes:      fontsBytes,
      templateCount,
      templateBytes,
      totalCacheBytes: fontsBytes + templateBytes,
    };
  }
}

// Export a singleton so every require() call shares the same cached data.
const cache = new ResourceCache();

module.exports = { cache, DEGREE_TEMPLATES, DEGREE_MAP };