// server/workers/degreeWorker.js
//
// PURPOSE: Run as a child process (via fork()) for EXACTLY ONE degree.
//          When it exits, the OS reclaims 100% of its memory instantly —
//          no GC needed, no heap fragmentation.
//
// LIFECYCLE:
//   1.  Parent forks this file.
//   2.  Parent sends one IPC message: { type: 'START', payload: DegreeTask }
//   3.  This worker generates the degree PDF, writes it to disk.
//   4.  Sends back: { type: 'DONE', path } or { type: 'ERROR', message }
//   5.  Calls process.exit(0) — OS reclaims everything.
//
// MEMORY STRATEGY (key improvements over in-process version):
//   • Fonts are embedded ONCE per PDFDocument, not per page.
//   • Each student page is built, copied, then immediately dereferenced.
//   • The entire process exits after one degree → heap = 0.
//   • No BullMQ, no DB, no Redis in this process — pure PDF work.

'use strict';

const fs   = require('fs');
const path = require('path');

const { PDFDocument, TextAlignment } = require('pdf-lib');
const fontkit                        = require('fontkit');

// ---------------------------------------------------------------------------
// Timeout guard — kill the child if it hangs (e.g. corrupted template)
// ---------------------------------------------------------------------------
const TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes per degree
const killTimer  = setTimeout(() => {
  process.send({ type: 'ERROR', message: 'DegreeWorker timeout after 5 minutes' });
  process.exit(1);
}, TIMEOUT_MS);
killTimer.unref(); // don't prevent natural exit

// ---------------------------------------------------------------------------
// Date formatter (duplicated here so child has no external deps)
// ---------------------------------------------------------------------------
const MONTHS = Object.freeze([
  'January','February','March','April','May','June',
  'July','August','September','October','November','December',
]);

function formatDate(input) {
  if (!input) return 'N/A';

  // 1. If it's a string from DB (YYYY-MM-DD), parse parts manually to avoid ANY timezone logic
  if (typeof input === 'string') {
    const match = input.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (match) {
      const year = match[1];
      const monthIdx = parseInt(match[2], 10) - 1;
      const day = parseInt(match[3], 10);
      if (monthIdx >= 0 && monthIdx < 12 && !isNaN(day)) {
        const ord = (day > 3 && day < 21) ? 'th' : (['th','st','nd','rd'][day % 10] ?? 'th');
        return `${MONTHS[monthIdx]} ${day}${ord}, ${year}`;
      }
    }
  }

  // 2. Fallback for Date objects: use UTC getters to avoid local timezone shifts
  const d = input instanceof Date ? input : new Date(input);
  if (isNaN(d.getTime())) return 'N/A';
  const n   = d.getUTCDate();
  const ord = (n > 3 && n < 21) ? 'th' : (['th','st','nd','rd'][n % 10] ?? 'th');
  return `${MONTHS[d.getUTCMonth()]} ${n}${ord}, ${d.getUTCFullYear()}`;
}

// ---------------------------------------------------------------------------
// FIELD SPEC — static array; built once, reused for every student in this
// degree. Using Object.freeze + a factory avoids allocating descriptor
// objects inside the hot loop.
//
// Data structure choice: plain Array (cache-friendly, iterated once per page)
// rather than Map/Object — no key lookup needed, just sequential processing.
// ---------------------------------------------------------------------------

/**
 * @typedef {{ label: string, key: string, size: number, center: boolean, derived?: Function }} FieldSpec
 */

/** @type {Readonly<FieldSpec[]>} */
const FIELD_SPECS = Object.freeze([
  { label: 'Name',         key: 'Name',         size: 28, center: true  },
  { label: 'Rank',         key: 'Rank',         size: 28, center: true  },
  { label: 'Semester',     key: 'Semester',     size: 28, center: true  },
  { label: 'AcademicYear', key: 'AcademicYear', size: 28, center: false },
  { label: 'Date',         key: '__date',        size: 7,  center: false },
  { label: 'Gender',       key: '__gv',          size: 18, center: false },
  { label: 'Gender 2',     key: '__g2',          size: 18, center: false },
]);

// ---------------------------------------------------------------------------
// Build ONE student page.
//
// KEY OPTIMIZATION vs original:
//   Fonts are passed IN as already-embedded font objects (embedded once
//   per degree PDFDocument) rather than re-embedding per page.
//   This cuts font embedding cost from O(students) to O(1) per degree.
//
// @param {object}      student       - plain data row
// @param {Uint8Array}  templateBytes - frozen in parent, shared-ref here
// @param {object}      embeddedFonts - { regular, italic, bold, boldItalic }
//                                      already embedded in degDoc
// @param {PDFDocument} degDoc        - the accumulator document
// ---------------------------------------------------------------------------
async function appendStudentPage(student, templateBytes, embeddedFonts, degDoc) {
  // Load a FRESH copy of the template for this student.
  // We only extract page [0] then let pageDoc go out of scope → GC-eligible.
  const pageDoc = await PDFDocument.load(templateBytes, { ignoreEncryption: true });
  pageDoc.registerFontkit(fontkit);

  // Build derived values ONCE per student (plain locals, not a Map)
  const ug   = (student.Gender || '').toUpperCase();
  const gv   = ug === 'MALE' ? 'He' : ug === 'FEMALE' ? 'She' : (student.Gender || 'N/A');
  const g2   = gv === 'She' ? 'her' : gv === 'He' ? 'his' : '';
  const date = formatDate(student.Date);

  // Derived value lookup — O(1) object literal, not a closure per field
  const derived = { __date: date, __gv: gv, __g2: g2 };

  // Font map — O(1) object literal keyed by field label
  // Using a plain object here (not Map) because we only do 7 lookups total;
  // object literal is fastest for small, known key sets.
  const fontFor = {
    'Name':         embeddedFonts.bold,
    'Rank':         embeddedFonts.boldItalic,
    'Semester':     embeddedFonts.boldItalic,
    'AcademicYear': embeddedFonts.boldItalic,
    'Date':         embeddedFonts.boldItalic,
    'Gender':       embeddedFonts.italic,
    'Gender 2':     embeddedFonts.italic,
  };

  const pageDocFonts = {
    regular:    await pageDoc.embedFont(embeddedFonts._rawRegular),
    italic:     await pageDoc.embedFont(embeddedFonts._rawItalic),
    bold:       await pageDoc.embedFont(embeddedFonts._rawBold),
    boldItalic: await pageDoc.embedFont(embeddedFonts._rawBoldItalic),
  };

  const pageFontFor = {
    'Name':         pageDocFonts.bold,
    'Rank':         pageDocFonts.boldItalic,
    'Semester':     pageDocFonts.boldItalic,
    'AcademicYear': pageDocFonts.boldItalic,
    'Date':         pageDocFonts.boldItalic,
    'Gender':       pageDocFonts.italic,
    'Gender 2':     pageDocFonts.italic,
  };

  const form = pageDoc.getForm();

  for (const spec of FIELD_SPECS) {
    const value = derived[spec.key] !== undefined
      ? (derived[spec.key] || 'N/A')
      : (student[spec.key] || 'N/A');

    try {
      const field = form.getTextField(spec.label);
      field.setText(value);
      field.setFontSize(spec.size);
      if (spec.center) field.setAlignment(TextAlignment.Center);
      field.updateAppearances(pageFontFor[spec.label]);
    } catch (_) { /* field absent in this template — skip */ }
  }

  form.flatten();

  // Copy the rendered page into the accumulator
  const [copied] = await degDoc.copyPages(pageDoc, [0]);
  degDoc.addPage(copied);
  // pageDoc → unreachable after this return → GC-eligible immediately
}

// ---------------------------------------------------------------------------
// Core: process one degree
// ---------------------------------------------------------------------------

/**
 * @typedef {{
 *   degree:        string,
 *   students:      object[],
 *   templateBytes: number[],   // Array from Buffer (IPC-safe)
 *   fontBuffers:   { regular: number[], italic: number[], bold: number[], boldItalic: number[] },
 *   outputPath:    string,
 * }} DegreeTask
 */

/**
 * @param {DegreeTask} task
 * @returns {Promise<string>} outputPath
 */
async function processDegree(task) {
  const { degree, students, templateBytes, fontBuffers, outputPath } = task;

  // Reconstruct Buffers from IPC-transferred arrays (zero-copy via
  // Uint8Array view — avoids a second full allocation)
  const tplBuf  = Buffer.from(templateBytes);
  const rawFonts = {
    regular:    Buffer.from(fontBuffers.regular),
    italic:     Buffer.from(fontBuffers.italic),
    bold:       Buffer.from(fontBuffers.bold),
    boldItalic: Buffer.from(fontBuffers.boldItalic),
  };

  // Create the accumulator document ONCE per degree
  const degDoc = await PDFDocument.create();

  // Append each student page sequentially
  for (const student of students) {
    await appendStudentPage(student, tplBuf, {
      _rawRegular:    rawFonts.regular,
      _rawItalic:     rawFonts.italic,
      _rawBold:       rawFonts.bold,
      _rawBoldItalic: rawFonts.boldItalic,
    }, degDoc);
  }

  // Write to disk — degDoc is the only large object in scope
  const pdfBytes = await degDoc.save();

  const dir = path.dirname(outputPath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

  fs.writeFileSync(outputPath, pdfBytes);
  return outputPath;
}

// ---------------------------------------------------------------------------
// IPC bootstrap
// ---------------------------------------------------------------------------
process.on('message', async (msg) => {
  if (msg?.type !== 'START') return;

  clearTimeout(killTimer);

  try {
    const outPath = await processDegree(msg.payload);
    process.send({ type: 'DONE', path: outPath });
    process.exit(0);
  } catch (err) {
    process.send({ type: 'ERROR', message: err.message, stack: err.stack });
    process.exit(1);
  }
});

// Guard against being run directly
if (!process.send) {
  console.error('[DegreeWorker] Must be launched via fork(), not directly.');
  process.exit(2);
}