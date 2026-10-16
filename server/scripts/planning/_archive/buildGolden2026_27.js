#!/usr/bin/env node
/**
 * Parse "Academic Planning - AY 2026-27.xlsx" and produce golden fixture JSON files
 * matching the format used by the acceptance test infrastructure.
 *
 * Run from server/: node scripts/planning/buildGolden2026_27.js
 *
 * Outputs:
 *   1. service/planning/generation/__fixtures__/golden_2026_27_expected.json (compact)
 *   2. service/planning/reports/__fixtures__/golden_2026_27.json             (full)
 */
'use strict';

const XLSX = require('xlsx');
const path = require('path');
const fs = require('fs');

const EXCEL_PATH = path.resolve(__dirname, '../../../Academic Planning - AY 2026-27.xlsx');

// ─── helpers ───────────────────────────────────────────────────────────────────
function norm(s) {
  return (s || '').toString().trim();
}

function parseCredits(val) {
  const n = parseFloat(val);
  return isNaN(n) ? 0 : n;
}

function findCol(row, aliases) {
  for (const a of aliases) {
    if (row.hasOwnProperty(a)) return a;
  }
  const keys = Object.keys(row);
  for (const a of aliases) {
    const match = keys.find(k => k.toLowerCase().trim() === a.toLowerCase().trim());
    if (match) return match;
  }
  return null;
}

// ─── main ──────────────────────────────────────────────────────────────────────
function main() {
  console.log(`Reading: ${EXCEL_PATH}`);
  if (!fs.existsSync(EXCEL_PATH)) {
    console.error('ERROR: Excel file not found at', EXCEL_PATH);
    process.exit(1);
  }

  const workbook = XLSX.readFile(EXCEL_PATH);
  console.log('Sheet names:', workbook.SheetNames);

  // Print structure of each sheet for discovery
  for (const sheetName of workbook.SheetNames) {
    const ws = workbook.Sheets[sheetName];
    const data = XLSX.utils.sheet_to_json(ws, { defval: '' });
    console.log(`\n=== Sheet: "${sheetName}" — ${data.length} rows ===`);
    if (data.length > 0) {
      console.log('Columns:', Object.keys(data[0]));
      for (let i = 0; i < Math.min(3, data.length); i++) {
        console.log(`  Row ${i}:`, JSON.stringify(data[i]).substring(0, 300));
      }
    }
  }

  // ── Find the main course offerings sheet ────────────────────────────────────
  const courseCodeAliases = ['course_code', 'coursecode', 'course code', 'code', 'Course Code'];
  const batchAliases = ['batch', 'Batch'];
  const semesterAliases = ['semester', 'Semester', 'sem', 'Sem'];
  const creditAliases = ['credits', 'Credits', 'credit', 'Credit'];
  const sectionAliases = ['sections', 'Sections', 'section_count', 'no_of_sections', 'No. of Sections',
    'No of Sections', 'no. of sections', 'Number of Sections'];
  const deptAliases = ['department', 'Department', 'dept', 'Dept'];
  const schoolAliases = ['school', 'School'];
  const areaAliases = ['area', 'Area'];
  const capAliases = ['capacity', 'Capacity', 'cap', 'Cap', 'Section Capacity', 'section_capacity',
    'Section Size', 'section_size', 'class_size', 'Class Size'];

  let mainSheet = null;
  let mainData = null;

  for (const sheetName of workbook.SheetNames) {
    const ws = workbook.Sheets[sheetName];
    const data = XLSX.utils.sheet_to_json(ws, { defval: '' });
    if (data.length < 10) continue;

    const sample = data[0];
    const ccCol = findCol(sample, courseCodeAliases);
    if (ccCol) {
      mainSheet = sheetName;
      mainData = data;
      console.log(`\n>>> Selected main sheet: "${sheetName}" (${data.length} rows, course_code col = "${ccCol}")`);
      break;
    }
  }

  if (!mainData) {
    console.error('ERROR: Could not identify a sheet with course_code column.');
    for (const sheetName of workbook.SheetNames) {
      const ws = workbook.Sheets[sheetName];
      const data = XLSX.utils.sheet_to_json(ws, { defval: '' });
      if (data.length > 0) {
        console.error(`  "${sheetName}": ${Object.keys(data[0]).join(', ')}`);
      }
    }
    process.exit(1);
  }

  // ── Map columns ─────────────────────────────────────────────────────────────
  const sample = mainData[0];
  const ccCol = findCol(sample, courseCodeAliases);
  const batchCol = findCol(sample, batchAliases);
  const semCol = findCol(sample, semesterAliases);
  const creditCol = findCol(sample, creditAliases);
  const secCol = findCol(sample, sectionAliases);
  const deptCol = findCol(sample, deptAliases);
  const schoolCol = findCol(sample, schoolAliases);
  const areaCol = findCol(sample, areaAliases);
  const capCol = findCol(sample, capAliases);

  console.log('\nColumn mapping:');
  console.log('  course_code:', ccCol);
  console.log('  batch:', batchCol);
  console.log('  semester:', semCol);
  console.log('  credits:', creditCol);
  console.log('  sections:', secCol);
  console.log('  department:', deptCol);
  console.log('  school:', schoolCol);
  console.log('  area:', areaCol);
  console.log('  capacity:', capCol);

  // ── Compute metrics ─────────────────────────────────────────────────────────
  const uniqueCourses = new Set();
  const offerings = new Map();
  let totalSections = 0;
  let totalCredits = 0;

  const schoolStats = new Map();
  const deptStats = new Map();
  const capacityDist = new Map();
  const sectionCountDist = new Map();

  for (const row of mainData) {
    const courseCode = norm(row[ccCol]);
    if (!courseCode) continue;

    const batch = batchCol ? norm(row[batchCol]) : '';
    const semester = semCol ? norm(row[semCol]) : '';
    const credits = creditCol ? parseCredits(row[creditCol]) : 0;
    const sections = secCol ? (parseInt(row[secCol], 10) || 1) : 1;
    const dept = deptCol ? norm(row[deptCol]) : '';
    const school = schoolCol ? norm(row[schoolCol]) : '';
    const capacity = capCol ? (parseInt(row[capCol], 10) || 0) : 0;

    uniqueCourses.add(courseCode.toUpperCase());

    const offeringKey = `${batch}|${semester}|${courseCode.toUpperCase()}`;
    if (!offerings.has(offeringKey)) {
      offerings.set(offeringKey, { sections: 0, credits, dept, school, capacity });
    }
    const off = offerings.get(offeringKey);
    off.sections += sections;

    totalSections += sections;
    totalCredits += credits;

    if (school) {
      if (!schoolStats.has(school)) schoolStats.set(school, { sections: 0, credits: 0 });
      const ss = schoolStats.get(school);
      ss.sections += sections;
      ss.credits += credits;
    }

    if (dept) {
      if (!deptStats.has(dept)) deptStats.set(dept, { sections: 0, credits: 0 });
      const ds = deptStats.get(dept);
      ds.sections += sections;
      ds.credits += credits;
    }

    if (capacity > 0) {
      const capBucket = [20, 25, 30, 40, 50, 60, 75, 150].includes(capacity) ? String(capacity) : 'other';
      capacityDist.set(capBucket, (capacityDist.get(capBucket) || 0) + sections);
    }
  }

  for (const [, off] of offerings) {
    const s = off.sections;
    const bucket = s >= 5 ? '5+' : String(s);
    sectionCountDist.set(bucket, (sectionCountDist.get(bucket) || 0) + 1);
  }

  // ── Build golden JSONs ──────────────────────────────────────────────────────
  const schoolSummary = [...schoolStats.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([school, s]) => ({ school, sections: s.sections, credits: s.credits }));

  const departmentSummary = [...deptStats.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([department, d]) => ({ department, sections: d.sections, credits: d.credits }));

  const sortedCapDist = {};
  for (const k of ['20', '25', '30', '40', '50', '60', '75', '150', 'other']) {
    if (capacityDist.has(k)) sortedCapDist[k] = capacityDist.get(k);
  }

  const sortedSecDist = {};
  for (const k of ['1', '2', '3', '4', '5+']) {
    if (sectionCountDist.has(k)) sortedSecDist[k] = sectionCountDist.get(k);
  }

  const facultyRequired = Math.ceil(totalCredits / 12);

  const fullGolden = {
    academic_year: 'AY 2026-27',
    section_rows: totalSections,
    unique_offerings: offerings.size,
    unique_courses: uniqueCourses.size,
    total_credits: totalCredits,
    school_summary: schoolSummary,
    department_summary: departmentSummary,
    faculty_sufficiency: {
      required: facultyRequired,
      strength: null,
      sufficiency: null,
    },
    capacity_distribution: Object.keys(sortedCapDist).length > 0 ? sortedCapDist : undefined,
    section_count_distribution: Object.keys(sortedSecDist).length > 0 ? sortedSecDist : undefined,
  };

  const compactGolden = {
    section_rows: totalSections,
    unique_courses: uniqueCourses.size,
    total_credits: totalCredits,
    unique_offerings: offerings.size,
    faculty_required: facultyRequired,
    faculty_strength: null,
    faculty_sufficiency: null,
  };

  // ── Write outputs ───────────────────────────────────────────────────────────
  const compactPath = path.resolve(__dirname, '../../service/planning/generation/__fixtures__/golden_2026_27_expected.json');
  const fullPath = path.resolve(__dirname, '../../service/planning/reports/__fixtures__/golden_2026_27.json');

  fs.mkdirSync(path.dirname(compactPath), { recursive: true });
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });

  fs.writeFileSync(compactPath, JSON.stringify(compactGolden, null, 2) + '\n', 'utf8');
  console.log(`\n✓ Compact golden written to: ${compactPath}`);

  fs.writeFileSync(fullPath, JSON.stringify(fullGolden, null, 2) + '\n', 'utf8');
  console.log(`✓ Full golden written to:    ${fullPath}`);

  // ── Print summary ───────────────────────────────────────────────────────────
  console.log('\n============================================================');
  console.log('     Golden Fixture Summary — AY 2026-27');
  console.log('============================================================');
  console.log(`  Sections:         ${totalSections}`);
  console.log(`  Unique courses:   ${uniqueCourses.size}`);
  console.log(`  Unique offerings: ${offerings.size}`);
  console.log(`  Total credits:    ${totalCredits}`);
  console.log(`  Faculty required: ${facultyRequired} (est.)`);
  console.log('');
  console.log('  School summary:');
  for (const s of schoolSummary) {
    console.log(`    ${s.school.padEnd(25)} sections=${String(s.sections).padStart(4)}  credits=${String(s.credits).padStart(5)}`);
  }
  console.log('');
  console.log('  Department summary:');
  for (const d of departmentSummary) {
    console.log(`    ${d.department.padEnd(25)} sections=${String(d.sections).padStart(4)}  credits=${String(d.credits).padStart(5)}`);
  }
  if (Object.keys(sortedCapDist).length > 0) {
    console.log('');
    console.log('  Capacity distribution:');
    for (const [k, v] of Object.entries(sortedCapDist)) {
      console.log(`    cap=${k.padStart(4)}  → ${v} sections`);
    }
  }
  if (Object.keys(sortedSecDist).length > 0) {
    console.log('');
    console.log('  Section count distribution:');
    for (const [k, v] of Object.entries(sortedSecDist)) {
      console.log(`    ${k.padStart(3)} section(s) → ${v} offerings`);
    }
  }
  console.log('\n============================================================\n');
}

main();
