// server/scripts/planning/seedCourseOwnersFromXlsx.js
'use strict';

/**
 * Task 6: Seed Course Owners from Excel workbook.
 * Usage: node server/scripts/planning/seedCourseOwnersFromXlsx.js <path-to-xlsx>
 *
 * Reads sheet "Unique Course 27-28" (header row 1):
 * - Col D (Course Code): course_code
 * - Col K: area
 * - Col L: department
 * - Col M: school
 * - source = 'XLSX'
 *
 * Resolves FKs to app.department, app.school, app.area by lower(trim(name)).
 * Emits count of rows read (expect 909) and unresolved department/school/area names.
 */

const path = require('path');
const ExcelJS = require('exceljs');
const sequelize = require('../../config/connection');
const { PlanCourseOwner } = require('../../models/planning');
const Department = require('../../models/Department');
const School = require('../../models/School');
const Area = require('../../models/Area');

function cleanCellValue(val) {
  if (val === null || val === undefined) return '';
  if (typeof val === 'object') {
    // ExcelJS formula or rich text
    if (val.result !== undefined) return String(val.result).trim();
    if (val.text !== undefined) return String(val.text).trim();
    if (Array.isArray(val.richText)) {
      return val.richText.map(r => r.text || '').join('').trim();
    }
  }
  return String(val).trim();
}

async function main() {
  const xlsxPath = process.argv[2];
  if (!xlsxPath) {
    console.error('Usage: node server/scripts/planning/seedCourseOwnersFromXlsx.js <path-to-xlsx>');
    process.exit(1);
  }

  const resolvedPath = path.resolve(process.cwd(), xlsxPath);
  console.log(`Loading workbook from: ${resolvedPath}`);

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(resolvedPath);

  // Look for sheet "Unique Course 27-28" or similar
  let worksheet = workbook.getWorksheet('Unique Course 27-28');
  if (!worksheet) {
    // Try case-insensitive lookup
    worksheet = workbook.worksheets.find(ws =>
      ws.name.trim().toLowerCase().includes('unique course')
    );
  }

  if (!worksheet) {
    console.error('Worksheet "Unique Course 27-28" not found in workbook!');
    console.error('Available sheets:', workbook.worksheets.map(w => w.name));
    process.exit(1);
  }

  console.log(`Found sheet: "${worksheet.name}" (${worksheet.rowCount} rows)`);

  // Load master entities for FK resolution
  const [departments, schools, areas] = await Promise.all([
    Department.findAll({ raw: true }),
    School.findAll({ raw: true }),
    Area.findAll({ raw: true }),
  ]);

  const deptMap = new Map();
  for (const d of departments) {
    if (d.description) deptMap.set(d.description.trim().toLowerCase(), d.id);
  }

  const schoolMap = new Map();
  for (const s of schools) {
    if (s.description) schoolMap.set(s.description.trim().toLowerCase(), s.id);
  }

  const areaMap = new Map();
  for (const a of areas) {
    if (a.name) areaMap.set(a.name.trim().toLowerCase(), a.id);
  }

  const unresolvedDepts = new Set();
  const unresolvedSchools = new Set();
  const unresolvedAreas = new Set();

  let rowsRead = 0;
  const ownersToUpsert = [];

  worksheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return; // skip header

    const courseCode = cleanCellValue(row.getCell(4).value).toUpperCase(); // Col D
    const area = cleanCellValue(row.getCell(11).value);                   // Col K
    const department = cleanCellValue(row.getCell(12).value);             // Col L
    const school = cleanCellValue(row.getCell(13).value);                 // Col M

    if (!courseCode) {
      return;
    }

    rowsRead++;

    // Resolve FKs
    let department_id = null;
    let school_id = null;
    let area_id = null;

    if (department) {
      const match = deptMap.get(department.toLowerCase());
      if (match) department_id = match;
      else unresolvedDepts.add(department);
    }

    if (school) {
      const match = schoolMap.get(school.toLowerCase());
      if (match) school_id = match;
      else unresolvedSchools.add(school);
    }

    if (area) {
      const match = areaMap.get(area.toLowerCase());
      if (match) area_id = match;
      else unresolvedAreas.add(area);
    }

    ownersToUpsert.push({
      course_code: courseCode,
      area: area || '-',
      department: department || '-',
      school: school || '-',
      area_id,
      department_id,
      school_id,
      source: 'XLSX',
      updated_at: new Date(),
    });
  });

  console.log(`\n=================================================`);
  console.log(`Rows read with Course Code: ${rowsRead} (expected: 909)`);
  console.log(`=================================================\n`);

  // Upsert in batches
  let upsertedCount = 0;
  for (const owner of ownersToUpsert) {
    await PlanCourseOwner.upsert(owner);
    upsertedCount++;
  }

  console.log(`Successfully upserted ${upsertedCount} course owners.\n`);

  // Report unresolved master records
  console.log('--- Unresolved Master Entities ---');
  console.log(`Unresolved Departments (${unresolvedDepts.size}):`, Array.from(unresolvedDepts));
  console.log(`Unresolved Schools (${unresolvedSchools.size}):`, Array.from(unresolvedSchools));
  console.log(`Unresolved Areas (${unresolvedAreas.size}):`, Array.from(unresolvedAreas));
  console.log('----------------------------------\n');

  await sequelize.close();
}

main().catch(async (err) => {
  console.error('Fatal error in seedCourseOwnersFromXlsx:', err);
  try {
    await sequelize.close();
  } catch {}
  process.exit(1);
});
