#!/usr/bin/env node
// server/scripts/planning/reconcileExcelPlan.js
//
// Compare a manual Excel academic plan with the Annexure (the authority) and, when a planning cycle is given, with the
// system's core headcounts. Every Excel row that disagrees with the Annexure is FLAGGED; Annexure core offerings with
// students that the Excel omits are listed too. READ-ONLY: it only runs SELECTs.
//
//   node scripts/planning/reconcileExcelPlan.js --excel "D:/Academic Planning AY 2027-28.xlsx" \
//        --sheet "Academic Planning AY 2027-28" --ay 2027-28 [--cycle 25] [--out ./reconcile-out]
//
// Excel columns used (header names): Academic Year (optional filter), Batch, Semester, Course Code, Course Title, Credits,
// Capacity, Major, Minor. A Batch like "UGLE2026/BDES2026" applies to both batches.

'use strict';

require('dotenv').config();
const fs = require('fs');
const path = require('path');
const ExcelJS = require('exceljs');
const { QueryTypes } = require('sequelize');
const sequelize = require('../../config/connection');
const {
  V, normSemester, parseCapacity, classifyExcelOffering, annexureMissingFromExcel,
} = require('../../service/planning/reports/excelAnnexureReconcile');

function parseArgs(argv) {
  const a = { out: 'reconcile-out' };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--') && argv[i + 1] !== undefined) a[argv[i].slice(2)] = argv[++i];
  }
  if (!a.excel || !a.sheet || !a.ay) {
    console.error('usage: reconcileExcelPlan.js --excel <file.xlsx> --sheet <name> --ay <2026-27> [--cycle <id>] [--out <dir>]');
    process.exit(2);
  }
  return a;
}

const cellText = (cell) => {
  const v = cell?.value;
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') {
    if (v.result !== undefined) return String(v.result ?? '');
    if (v.richText) return v.richText.map(r => r.text).join('');
    if (v.text !== undefined) return String(v.text);
    return '';
  }
  return String(v);
};

async function readExcelOfferings(file, sheetName, ay) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  const ws = wb.getWorksheet(sheetName);
  if (!ws) throw new Error(`sheet "${sheetName}" not found (have: ${wb.worksheets.map(s => s.name).join(', ')})`);
  const header = {};
  ws.getRow(1).eachCell((cell, col) => { header[cellText(cell).trim()] = col; });
  for (const need of ['Batch', 'Semester', 'Course Code']) if (!header[need]) throw new Error(`column "${need}" missing`);
  const get = (row, name) => (header[name] ? cellText(row.getCell(header[name])).trim() : '');

  const offerings = new Map();
  ws.eachRow((row, n) => {
    if (n === 1) return;
    const course = get(row, 'Course Code');
    if (!course) return;
    const rowAy = get(row, 'Academic Year');
    if (rowAy && rowAy.replace(/^AY\s*/i, '') !== ay) return;
    for (const batch of get(row, 'Batch').split('/').map(b => b.trim()).filter(Boolean)) {
      const key = `${batch}|${normSemester(get(row, 'Semester'))}|${course}`;
      const o = offerings.get(key) || {
        batch, semester: normSemester(get(row, 'Semester')), course, title: get(row, 'Course Title'), credits: get(row, 'Credits'),
        sections: 0, capacityTotal: 0, tags: { major: [], minor: [] },
      };
      o.sections += 1;
      o.capacityTotal += parseCapacity(get(row, 'Capacity'));
      o.tags.major.push(get(row, 'Major'));
      o.tags.minor.push(get(row, 'Minor'));
      offerings.set(key, o);
    }
  });
  for (const o of offerings.values()) o.capacity = o.sections ? Math.round(o.capacityTotal / o.sections) : 0;
  return offerings;
}

const csvCell = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const writeCsv = (file, header, rows) => fs.writeFileSync(file, '\ufeff' + [header, ...rows].map(r => r.map(csvCell).join(',')).join('\n') + '\n');

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const [{ db }] = await sequelize.query('select current_database() as db', { type: QueryTypes.SELECT });
  console.log(`database: ${db} | excel: ${args.excel} [${args.sheet}] | AY ${args.ay}${args.cycle ? ` | cycle ${args.cycle}` : ' | no cycle (headcount checks skipped)'}`);

  const offerings = await readExcelOfferings(args.excel, args.sheet, args.ay);

  const annexure = await sequelize.query(
    `SELECT batch, semester, course_code, course_title, credits, attribute, category, short_name, area
       FROM app.annexure WHERE academic_year = :ay AND code NOT LIKE 'bpy1-%'`,
    { replacements: { ay: args.ay }, type: QueryTypes.SELECT }
  );
  const annexureBy = new Map();
  for (const a of annexure) {
    const k = `${a.batch}|${String(a.course_code).trim().toUpperCase()}`;
    (annexureBy.get(k) || annexureBy.set(k, []).get(k)).push(a);
  }

  const headcounts = {};
  if (args.cycle) {
    const rows = await sequelize.query(
      `SELECT batch, semester_norm, course_code, core_headcount FROM app.v_plan_course_headcount WHERE cycle_id = :c`,
      { replacements: { c: Number(args.cycle) }, type: QueryTypes.SELECT }
    );
    for (const r of rows) headcounts[`${r.batch}|${normSemester(r.semester_norm)}|${r.course_code}`] = Number(r.core_headcount) || 0;
  }

  const flagged = [];
  const tally = {};
  for (const [key, o] of [...offerings.entries()].sort()) {
    const ann = annexureBy.get(`${o.batch}|${o.course.toUpperCase()}`) || [];
    const hc = args.cycle ? (headcounts[key] ?? 0) : null;
    const { verdict, reason } = classifyExcelOffering(o, ann, hc);
    tally[verdict] = (tally[verdict] || 0) + 1;
    flagged.push([o.batch, o.semester, o.course, o.title, o.credits, o.sections, o.capacity, hc ?? '', verdict, reason]);
  }

  fs.mkdirSync(args.out, { recursive: true });
  const stem = `AY-${args.ay}`;
  writeCsv(path.join(args.out, `excel-vs-annexure-${stem}.csv`),
    ['Batch', 'Semester', 'Course', 'Title', 'Credits', 'Excel sections', 'Excel capacity', 'System core headcount', 'Verdict', 'Reason (Annexure wins)'],
    flagged);

  const missing = annexureMissingFromExcel(annexure, new Set(offerings.keys()), headcounts)
    .sort((a, b) => (a.batch + a.semester + a.course_code).localeCompare(b.batch + b.semester + b.course_code));
  writeCsv(path.join(args.out, `annexure-missing-from-excel-${stem}.csv`),
    ['Batch', 'Semester', 'Course', 'System core headcount', 'Verdict'],
    missing.map(m => [m.batch, m.semester, m.course_code, m.headcount, V.ANNEXURE_NOT_IN_EXCEL]));

  console.log('Excel offerings:', offerings.size);
  for (const [v, n] of Object.entries(tally).sort((a, b) => b[1] - a[1])) console.log(`  ${v.padEnd(42)} ${n}`);
  console.log(`  ${V.ANNEXURE_NOT_IN_EXCEL.padEnd(42)} ${missing.length}`);
  console.log('written to', path.resolve(args.out));
  await sequelize.close();
}

main().catch(e => { console.error('ERR', e.message); process.exit(1); });
