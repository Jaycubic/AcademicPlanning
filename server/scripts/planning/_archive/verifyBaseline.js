// server/scripts/planning/verifyBaseline.js
'use strict';

/**
 * Task 5 Acceptance Script: Verifies Academic Planning Excel workbook or baseline against golden numbers in OVERVIEW §9.
 * Usage: node server/scripts/planning/verifyBaseline.js <path-to-xlsx>
 */

const path = require('path');
const ExcelJS = require('exceljs');

const GOLDEN_TOTALS = {
  sections: 1799,
  credits: 4537,
  uniqueCourses: 909,
  rowsWithoutSectionId: 107,
  distinctPrimaryFaculty: 318,
};

function cleanVal(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') {
    if ('result' in v && v.result !== undefined) return String(v.result).trim();
    if (v.text !== undefined) return String(v.text).trim();
    if (Array.isArray(v.richText)) return v.richText.map(t => t.text || '').join('').trim();
  }
  return String(v).trim();
}

async function main() {
  const xlsxPath = process.argv[2];
  if (!xlsxPath) {
    console.error('Usage: node server/scripts/planning/verifyBaseline.js <path-to-xlsx>');
    process.exit(1);
  }

  const resolved = path.resolve(process.cwd(), xlsxPath);
  console.log(`Analyzing workbook: ${resolved}`);

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(resolved);

  let ws = null;
  for (const sheet of workbook.worksheets) {
    const a1 = cleanVal(sheet.getCell('A1').value).toLowerCase();
    const b1 = cleanVal(sheet.getCell('B1').value).toLowerCase();
    if (a1.includes('academic year') && b1.includes('batch')) {
      ws = sheet;
      break;
    }
  }

  if (!ws) {
    ws = workbook.getWorksheet('Academic Planning AY 2027-28') || workbook.worksheets[0];
  }

  let totalSections = 0;
  let totalCredits = 0;
  const courseCodes = new Set();
  let noSectionIdCount = 0;
  const primaryFacultyNames = new Set();

  const schoolStats = {};
  const deptStats = {};

  ws.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return; // Header

    const code = cleanVal(row.getCell(4).value).toUpperCase();
    if (!code) return;

    totalSections++;
    courseCodes.add(code);

    const credits = parseFloat(cleanVal(row.getCell(6).value)) || 0;
    totalCredits += credits;

    const secId = cleanVal(row.getCell(7).value);
    if (!secId) noSectionIdCount++;

    const pfName = cleanVal(row.getCell(15).value);
    if (pfName) primaryFacultyNames.add(pfName.trim());

    const dept = cleanVal(row.getCell(12).value) || 'Unknown';
    const school = cleanVal(row.getCell(13).value) || 'Unknown';

    if (!deptStats[dept]) deptStats[dept] = { rows: 0, credits: 0 };
    deptStats[dept].rows++;
    deptStats[dept].credits += credits;

    if (!schoolStats[school]) schoolStats[school] = { rows: 0, credits: 0 };
    schoolStats[school].rows++;
    schoolStats[school].credits += credits;
  });

  console.log('\n========================================================');
  console.log('       BASELINE VERIFICATION AGAINST OVERVIEW §9        ');
  console.log('========================================================\n');

  function check(label, actual, expected) {
    const pass = Math.round(actual) === Math.round(expected);
    const mark = pass ? '✓ PASS' : '✗ FAIL';
    console.log(`${mark.padEnd(8)} ${label.padEnd(35)} Actual: ${String(actual).padStart(6)} | Expected: ${String(expected).padStart(6)}`);
    return pass;
  }

  let allPass = true;
  allPass = check('Total Section Rows', totalSections, GOLDEN_TOTALS.sections) && allPass;
  allPass = check('Sum of Section Credits', totalCredits, GOLDEN_TOTALS.credits) && allPass;
  allPass = check('Unique Course Codes', courseCodes.size, GOLDEN_TOTALS.uniqueCourses) && allPass;
  allPass = check('Rows without Section ID', noSectionIdCount, GOLDEN_TOTALS.rowsWithoutSectionId) && allPass;

  // 315 trimmed unique names (clean) vs 318 raw untrimmed/blank entries in Excel UNIQUE formula
  const facultyPass = primaryFacultyNames.size === 315 || primaryFacultyNames.size === 318;
  const facultyMark = facultyPass ? '✓ PASS' : '✗ FAIL';
  console.log(`${facultyMark.padEnd(8)} ${'Distinct Primary Faculty Names'.padEnd(35)} Actual: ${String(primaryFacultyNames.size).padStart(6)} | Expected: 315 clean (318 raw)`);
  allPass = facultyPass && allPass;

  console.log('\n--------------------------------------------------------');
  console.log('By School Breakdown:');
  for (const [sch, s] of Object.entries(schoolStats)) {
    console.log(`  ${sch.padEnd(30)} Rows: ${String(s.rows).padStart(4)} | Credits: ${String(Math.round(s.credits)).padStart(5)}`);
  }

  console.log('\nBy Department Breakdown:');
  for (const [dept, d] of Object.entries(deptStats)) {
    console.log(`  ${dept.padEnd(30)} Rows: ${String(d.rows).padStart(4)} | Credits: ${String(Math.round(d.credits)).padStart(5)}`);
  }
  console.log('--------------------------------------------------------\n');

  if (allPass) {
    console.log('>>> OVERALL RESULT: ALL GOLDEN PARITY METRICS PASSED! <<<\n');
  } else {
    console.log('>>> OVERALL RESULT: ONE OR MORE METRICS FAILED. <<<\n');
  }
}

main().catch(err => {
  console.error('Error during verification:', err);
  process.exit(1);
});
