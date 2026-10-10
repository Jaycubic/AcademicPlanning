// server/service/planning/reports/xlsxExporter.js
'use strict';

const ExcelJS = require('exceljs');
const sequelize = require('../../../config/connection');
const { PlanCycle } = require('../../../models/planning');
const Department = require('../../../models/Department');
const School = require('../../../models/School');
const Area = require('../../../models/Area');
const { isActiveToken } = require('../activeFlag');
const { buildScopeClause, getSchoolSummary, getDepartmentSummary } = require('./summaryQueries');
const { getUniqueCoursesSummary } = require('./uniqueCourses');
const { getFacultySufficiency } = require('./sufficiency');
const { getPlanningWorkbookRows } = require('./planningWorkbookView');

const HEADER_FILL = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FF1E3C72' },
};

const HEADER_FONT = {
  name: 'Calibri',
  size: 11,
  bold: true,
  color: { argb: 'FFFFFFFF' },
};

const BOLD_FONT = {
  name: 'Calibri',
  size: 11,
  bold: true,
};

/**
 * Extracts short 2-digit academic year string (e.g. '27-28' from 'AY 2027-28').
 * @param {string} ay
 * @returns {string}
 */
function getShortAy(ay) {
  if (!ay) return 'Plan';
  const m = ay.match(/(?:AY\s*)?(?:20)?(\d{2})-(?:20)?(\d{2})/i);
  if (m) {
    return `${m[1]}-${m[2]}`;
  }
  return ay.replace(/\s+/g, '_');
}

/**
 * Generates the full or department-scoped Excel planning workbook.
 *
 * @param {number} cycleId
 * @param {object} opts
 * @param {string} [opts.scope='FULL'] - 'FULL' or 'DEPARTMENT'
 * @param {number[]} [opts.department_ids] - required when scope='DEPARTMENT'
 * @param {Function} [opts.onProgress] - callback (percent: number, message: string)
 * @returns {Promise<ExcelJS.Workbook>}
 */
async function buildPlanningWorkbook(cycleId, opts = {}) {
  const {
    scope = 'FULL',
    department_ids = null,
    onProgress = null,
  } = opts;

  const cycle = await PlanCycle.findByPk(cycleId);
  if (!cycle) {
    const err = new Error('Cycle not found');
    err.http = 404;
    err.code = 'CYCLE_NOT_FOUND';
    throw err;
  }

  const academicYear = cycle.academic_year || 'AY 2027-28';
  const shortAy = getShortAy(academicYear);
  const workload = cycle.workload_credits_per_faculty || 12;

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Academic Planning Engine';
  workbook.lastModifiedBy = 'Academic Planning Engine';
  workbook.created = new Date();
  workbook.modified = new Date();

  const isFull = scope === 'FULL';
  const scopeDepartmentIds = !isFull && Array.isArray(department_ids) && department_ids.length > 0
    ? department_ids.map(Number)
    : null;

  const scopeClause = buildScopeClause(scopeDepartmentIds, 'o');

  // Sheet 1 name
  const sheet1Name = `Academic Planning ${academicYear}`.slice(0, 31);
  const sheet2Name = `Unique Course ${shortAy}`.slice(0, 31);

  // -------------------------------------------------------------------------
  // Fetch active sections and offerings
  // -------------------------------------------------------------------------
  if (onProgress) onProgress(10, 'Fetching section rows...');

  const sectionSql = `
    SELECT 
      s.id AS section_pk,
      s.seq,
      s.batch,
      s.semester,
      s.course_code,
      s.section_id,
      s.capacity,
      COALESCE(s.major_attribute, o.major_attribute, '-') AS major,
      COALESCE(s.minor_attribute, o.minor_attribute, '-') AS minor,
      s.remark,
      o.id AS offering_id,
      o.course_title,
      o.credits::float8 AS credits,
      o.semester_no,
      COALESCE(o.area, '') AS area,
      COALESCE(o.department, 'Unassigned') AS department,
      COALESCE(o.school, 'Unassigned') AS school,
      -- Primary faculty
      (
        SELECT sf.is_tbd 
        FROM app.plan_section_faculty sf 
        WHERE sf.section_pk = s.id AND sf.role = 'PRIMARY' 
        LIMIT 1
      ) AS pf_is_tbd,
      (
        SELECT COALESCE(f.name, sf.faculty_name_raw) 
        FROM app.plan_section_faculty sf 
        LEFT JOIN app.faculty f ON f.id = sf.faculty_id
        WHERE sf.section_pk = s.id AND sf.role = 'PRIMARY' 
        LIMIT 1
      ) AS pf_name,
      (
        SELECT sf.employment_type 
        FROM app.plan_section_faculty sf 
        WHERE sf.section_pk = s.id AND sf.role = 'PRIMARY' 
        LIMIT 1
      ) AS pf_regular_visiting,
      (
        SELECT sf.credits::float8 
        FROM app.plan_section_faculty sf 
        WHERE sf.section_pk = s.id AND sf.role = 'PRIMARY' 
        LIMIT 1
      ) AS pf_credits,
      -- Secondary faculty
      (
        SELECT COALESCE(f.name, sf.faculty_name_raw) 
        FROM app.plan_section_faculty sf 
        LEFT JOIN app.faculty f ON f.id = sf.faculty_id
        WHERE sf.section_pk = s.id AND sf.role = 'SECONDARY' 
        LIMIT 1
      ) AS sf_name,
      (
        SELECT sf.employment_type 
        FROM app.plan_section_faculty sf 
        WHERE sf.section_pk = s.id AND sf.role = 'SECONDARY' 
        LIMIT 1
      ) AS sf_regular_visiting,
      (
        SELECT sf.credits::float8 
        FROM app.plan_section_faculty sf 
        WHERE sf.section_pk = s.id AND sf.role = 'SECONDARY' 
        LIMIT 1
      ) AS sf_credits
    FROM app.plan_section s
    JOIN app.plan_offering o ON o.id = s.offering_id
    WHERE s.cycle_id = :cycleId
      AND s.status = 'ACTIVE'
      AND o.status = 'ACTIVE'
      ${scopeClause.sql}
    ORDER BY s.course_code ASC, s.batch ASC, o.semester_no ASC NULLS LAST, s.seq ASC;
  `;

  const sectionRows = await sequelize.query(sectionSql, {
    replacements: { cycleId: parseInt(cycleId, 10), ...scopeClause.replacements },
    type: sequelize.QueryTypes.SELECT,
  });

  // -------------------------------------------------------------------------
  // SHEET 1: Academic Planning
  // -------------------------------------------------------------------------
  if (onProgress) onProgress(25, 'Building Sheet 1: Academic Planning...');

  const ws1 = workbook.addWorksheet(sheet1Name);
  const sheet1Headers = [
    'Academic Year', 'Batch', 'Semester', 'Course Code', 'Course Title', 'Credits',
    'Section ID', 'Capacity', 'Major', 'Minor', 'Area', 'Department', 'School',
    'PF Regular/Visiting', 'Primary Faculty Name', 'Primary Faculty Credits',
    'Secondary Faculty Name', 'SF Regular/Visiting', 'Secondary Faculty Credits', 'Remark',
  ];

  ws1.addRow(sheet1Headers);
  const hRow1 = ws1.getRow(1);
  hRow1.height = 24;
  hRow1.eachCell((cell) => {
    cell.fill = HEADER_FILL;
    cell.font = HEADER_FONT;
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
  });

  for (const r of sectionRows) {
    const pfName = r.pf_is_tbd ? 'TBD' : (r.pf_name || '');
    const sfName = r.sf_name || '';

    ws1.addRow([
      academicYear,
      r.batch || '',
      r.semester || '',
      r.course_code || '',
      r.course_title || '',
      r.credits !== null ? Number(r.credits) : '',
      r.section_id || '',
      r.capacity !== null && r.capacity !== undefined ? Number(r.capacity) : '',
      r.major || '-',
      r.minor || '-',
      r.area || '',
      r.department || '',
      r.school || '',
      r.pf_regular_visiting || '',
      pfName,
      r.pf_credits !== null && r.pf_credits !== undefined ? Number(r.pf_credits) : '',
      sfName,
      r.sf_regular_visiting || '',
      r.sf_credits !== null && r.sf_credits !== undefined ? Number(r.sf_credits) : '',
      r.remark || '',
    ]);
  }

  // Freeze row 1 and autofilter
  ws1.views = [{ state: 'frozen', ySplit: 1 }];
  ws1.autoFilter = { from: 'A1', to: `T${Math.max(1, sectionRows.length + 1)}` };
  setColumnWidths(ws1, [
    16, 22, 14, 16, 40, 10,
    14, 10, 14, 14, 20, 24, 24,
    20, 28, 14,
    28, 20, 14, 24,
  ]);

  // If DEPARTMENT scope, we only build Sheet 1 and Sheet 3
  if (!isFull) {
    if (onProgress) onProgress(60, 'Building Sheet 3: Summary...');
    await buildSummarySheet(workbook, cycleId, scopeDepartmentIds);
    if (onProgress) onProgress(100, 'Export complete');
    return workbook;
  }

  // -------------------------------------------------------------------------
  // SHEET 2: Unique Course
  // -------------------------------------------------------------------------
  if (onProgress) onProgress(40, 'Building Sheet 2: Unique Course...');

  const ws2 = workbook.addWorksheet(sheet2Name);
  const sheet2Headers = [
    ...sheet1Headers,
    'Total Credits',
    ' ',
  ];
  ws2.addRow(sheet2Headers);
  const hRow2 = ws2.getRow(1);
  hRow2.height = 24;
  hRow2.eachCell((cell) => {
    cell.fill = HEADER_FILL;
    cell.font = HEADER_FONT;
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
  });

  // Unique course = first active section of first-occurrence offering (lowest o.id)
  const uniqueOfferingSql = `
    WITH first_off AS (
      SELECT DISTINCT ON (o.course_code) o.id
      FROM app.plan_offering o
      WHERE o.cycle_id = :cycleId 
        AND o.status = 'ACTIVE'
        AND EXISTS (
          SELECT 1 FROM app.plan_section s 
          WHERE s.offering_id = o.id AND s.status = 'ACTIVE'
        )
      ORDER BY o.course_code, o.id ASC
    )
    SELECT fo.id AS offering_id FROM first_off fo;
  `;
  const uniqueOffRows = await sequelize.query(uniqueOfferingSql, {
    replacements: { cycleId: parseInt(cycleId, 10) },
    type: sequelize.QueryTypes.SELECT,
  });
  const firstOfferingIds = new Set(uniqueOffRows.map(r => Number(r.offering_id)));

  // Group sections by offering_id and take first section for first offerings
  const firstSectionsMap = new Map();
  for (const r of sectionRows) {
    if (firstOfferingIds.has(Number(r.offering_id))) {
      if (!firstSectionsMap.has(Number(r.offering_id))) {
        firstSectionsMap.set(Number(r.offering_id), r);
      }
    }
  }

  const uniqueSectionRows = Array.from(firstSectionsMap.values())
    .sort((a, b) => a.course_code.localeCompare(b.course_code));

  let rowIndex = 2;
  for (const r of uniqueSectionRows) {
    const pfName = r.pf_is_tbd ? 'TBD' : (r.pf_name || '');
    const sfName = r.sf_name || '';
    const pCred = r.pf_credits !== null && r.pf_credits !== undefined ? Number(r.pf_credits) : 0;
    const sCred = r.sf_credits !== null && r.sf_credits !== undefined ? Number(r.sf_credits) : 0;
    const totCred = pCred + sCred;

    const row = ws2.addRow([
      academicYear,
      r.batch || '',
      r.semester || '',
      r.course_code || '',
      r.course_title || '',
      r.credits !== null ? Number(r.credits) : '',
      r.section_id || '',
      r.capacity !== null && r.capacity !== undefined ? Number(r.capacity) : '',
      r.major || '-',
      r.minor || '-',
      r.area || '',
      r.department || '',
      r.school || '',
      r.pf_regular_visiting || '',
      pfName,
      r.pf_credits !== null && r.pf_credits !== undefined ? Number(r.pf_credits) : '',
      sfName,
      r.sf_regular_visiting || '',
      r.sf_credits !== null && r.sf_credits !== undefined ? Number(r.sf_credits) : '',
      r.remark || '',
      null, // Total Credits formula
      null, // Check formula
    ]);

    row.getCell(21).value = { formula: `P${rowIndex}+S${rowIndex}`, result: totCred };
    row.getCell(22).value = { formula: `U${rowIndex}=F${rowIndex}`, result: totCred === Number(r.credits) };

    rowIndex++;
  }

  ws2.views = [{ state: 'frozen', ySplit: 1 }];
  ws2.autoFilter = { from: 'A1', to: `V${Math.max(1, uniqueSectionRows.length + 1)}` };
  setColumnWidths(ws2, [
    16, 22, 14, 16, 40, 10,
    14, 10, 14, 14, 20, 24, 24,
    20, 28, 14,
    28, 20, 14, 24,
    14, 8,
  ]);

  // -------------------------------------------------------------------------
  // SHEET 3: Summary
  // -------------------------------------------------------------------------
  if (onProgress) onProgress(55, 'Building Sheet 3: Summary...');
  await buildSummarySheet(workbook, cycleId, null);

  // -------------------------------------------------------------------------
  // SHEET 4: Unique Course Summary
  // -------------------------------------------------------------------------
  if (onProgress) onProgress(70, 'Building Sheet 4: Unique Course Summary...');
  await buildUniqueSummarySheet(workbook, cycleId);

  // -------------------------------------------------------------------------
  // SHEET 5: Faculty Sufficiency
  // -------------------------------------------------------------------------
  if (onProgress) onProgress(80, 'Building Sheet 5: Faculty Sufficiency...');
  await buildSufficiencySheet(workbook, cycleId, sheet1Name, workload, academicYear);

  // -------------------------------------------------------------------------
  // SHEET 6: Faculty List
  // -------------------------------------------------------------------------
  if (onProgress) onProgress(90, 'Building Sheet 6: Faculty List...');
  await buildFacultyListSheet(workbook, cycle);

  if (onProgress) onProgress(100, 'Workbook built successfully');
  return workbook;
}

/**
 * Builds Sheet 3: Summary (School and Department side-by-side).
 */
async function buildSummarySheet(workbook, cycleId, scopeDepartmentIds) {
  const ws = workbook.addWorksheet('Summary');

  const [schoolData, deptData] = await Promise.all([
    getSchoolSummary(cycleId, scopeDepartmentIds),
    getDepartmentSummary(cycleId, scopeDepartmentIds),
  ]);

  // School Table: A2:C...
  ws.getCell('A2').value = 'School';
  ws.getCell('B2').value = 'COUNTA of Course Code';
  ws.getCell('C2').value = 'SUM of Credits';
  [ws.getCell('A2'), ws.getCell('B2'), ws.getCell('C2')].forEach(c => {
    c.font = BOLD_FONT;
  });

  let rowS = 3;
  for (const s of schoolData.rows) {
    ws.getCell(`A${rowS}`).value = s.school;
    ws.getCell(`B${rowS}`).value = s.sections;
    ws.getCell(`C${rowS}`).value = s.credits;
    rowS++;
  }
  // Grand Total for School
  ws.getCell(`A${rowS}`).value = 'Grand Total';
  ws.getCell(`A${rowS}`).font = BOLD_FONT;
  ws.getCell(`B${rowS}`).value = { formula: `SUM(B3:B${rowS - 1})`, result: schoolData.total.sections };
  ws.getCell(`B${rowS}`).font = BOLD_FONT;
  ws.getCell(`C${rowS}`).value = { formula: `SUM(C3:C${rowS - 1})`, result: schoolData.total.credits };
  ws.getCell(`C${rowS}`).font = BOLD_FONT;

  // Department Table: G2:I...
  ws.getCell('G2').value = 'Department';
  ws.getCell('H2').value = 'COUNTA of Course Code';
  ws.getCell('I2').value = 'SUM of Credits';
  [ws.getCell('G2'), ws.getCell('H2'), ws.getCell('I2')].forEach(c => {
    c.font = BOLD_FONT;
  });

  let rowD = 3;
  for (const d of deptData.rows) {
    ws.getCell(`G${rowD}`).value = d.department;
    ws.getCell(`H${rowD}`).value = d.sections;
    ws.getCell(`I${rowD}`).value = d.credits;
    rowD++;
  }
  // Grand Total for Department
  ws.getCell(`G${rowD}`).value = 'Grand Total';
  ws.getCell(`G${rowD}`).font = BOLD_FONT;
  ws.getCell(`H${rowD}`).value = { formula: `SUM(H3:H${rowD - 1})`, result: deptData.total.sections };
  ws.getCell(`H${rowD}`).font = BOLD_FONT;
  ws.getCell(`I${rowD}`).value = { formula: `SUM(I3:I${rowD - 1})`, result: deptData.total.credits };
  ws.getCell(`I${rowD}`).font = BOLD_FONT;

  setColumnWidths(ws, [28, 22, 16, 6, 6, 6, 28, 22, 16]);
}

/**
 * Builds Sheet 4: Unique Course Summary.
 */
async function buildUniqueSummarySheet(workbook, cycleId) {
  const ws = workbook.addWorksheet('Unique Course Summary');
  const uniqueData = await getUniqueCoursesSummary(cycleId);

  ws.getCell('A2').value = 'Department';
  ws.getCell('B2').value = 'COUNTA of Course Code';
  ws.getCell('C2').value = 'SUM of Credits';
  [ws.getCell('A2'), ws.getCell('B2'), ws.getCell('C2')].forEach(c => {
    c.font = BOLD_FONT;
  });

  let row = 3;
  for (const d of uniqueData.rows) {
    ws.getCell(`A${row}`).value = d.department;
    ws.getCell(`B${row}`).value = d.courses;
    ws.getCell(`C${row}`).value = d.credits;
    row++;
  }

  ws.getCell(`A${row}`).value = 'Grand Total';
  ws.getCell(`A${row}`).font = BOLD_FONT;
  ws.getCell(`B${row}`).value = { formula: `SUM(B3:B${row - 1})`, result: uniqueData.total.courses };
  ws.getCell(`B${row}`).font = BOLD_FONT;
  ws.getCell(`C${row}`).value = { formula: `SUM(C3:C${row - 1})`, result: uniqueData.total.credits };
  ws.getCell(`C${row}`).font = BOLD_FONT;

  setColumnWidths(ws, [28, 24, 16]);
}

/**
 * Builds Sheet 5: Faculty Sufficiency with live formulas.
 */
async function buildSufficiencySheet(workbook, cycleId, sheet1Name, workload, academicYear) {
  const ws = workbook.addWorksheet('Faculty Sufficiency');
  const suffData = await getFacultySufficiency(cycleId, { include_empty: false });

  // A1 title
  ws.getCell('A1').value = 'Faculty Sufficiency Year wise-Department wise';
  ws.getCell('A1').font = { ...BOLD_FONT, size: 14 };

  // Row 2
  ws.getCell('A2').value = 'Department';
  ws.getCell('B2').value = academicYear;
  ws.getCell('B2').font = BOLD_FONT;

  // Row 3 headers
  ws.getCell('A3').value = 'Department';
  ws.getCell('B3').value = `Total Credits\n ${academicYear}`;
  ws.getCell('C3').value = 'Total Faculty required';
  ws.getCell('D3').value = 'Current Faculty Strength';
  ws.getCell('E3').value = 'Faculty Sufficiency';

  const hRow = ws.getRow(3);
  hRow.height = 30;
  hRow.eachCell(cell => {
    cell.font = BOLD_FONT;
    cell.alignment = { vertical: 'middle', wrapText: true, horizontal: 'center' };
  });

  let row = 4;
  for (const d of suffData.rows) {
    ws.getCell(`A${row}`).value = d.department;
    ws.getCell(`B${row}`).value = {
      formula: `SUMIFS('${sheet1Name}'!F:F,'${sheet1Name}'!L:L,A${row})`,
      result: d.credits,
    };
    ws.getCell(`C${row}`).value = {
      formula: `ROUNDUP(B${row}/${workload},0)`,
      result: d.required,
    };
    ws.getCell(`D${row}`).value = {
      formula: `COUNTIFS('Faculty List'!J:J,A${row})`,
      result: d.strength,
    };
    ws.getCell(`E${row}`).value = {
      formula: `D${row}-C${row}`,
      result: d.sufficiency,
    };
    row++;
  }

  // Grand Total row
  ws.getCell(`A${row}`).value = 'Grand Total';
  ws.getCell(`A${row}`).font = BOLD_FONT;
  ws.getCell(`B${row}`).value = { formula: `SUM(B4:B${row - 1})`, result: suffData.total.credits };
  ws.getCell(`B${row}`).font = BOLD_FONT;
  ws.getCell(`C${row}`).value = { formula: `SUM(C4:C${row - 1})`, result: suffData.total.required };
  ws.getCell(`C${row}`).font = BOLD_FONT;
  ws.getCell(`D${row}`).value = { formula: `SUM(D4:D${row - 1})`, result: suffData.total.strength };
  ws.getCell(`D${row}`).font = BOLD_FONT;
  ws.getCell(`E${row}`).value = { formula: `SUM(E4:E${row - 1})`, result: suffData.total.sufficiency };
  ws.getCell(`E${row}`).font = BOLD_FONT;

  setColumnWidths(ws, [28, 20, 22, 24, 20]);
}

/**
 * Builds Sheet 6: Faculty List (active faculty only).
 */
async function buildFacultyListSheet(workbook, cycle) {
  const ws = workbook.addWorksheet('Faculty List');
  const headers = [
    'Sr No.', 'Emp Code', 'Name', 'DOJ', 'Designation', 'Designation with Area',
    'Secondary Designation', 'Faculty of', 'Reporting Manager', 'Department of', 'Area',
  ];

  ws.addRow(headers);
  const hRow = ws.getRow(1);
  hRow.height = 24;
  hRow.eachCell(cell => {
    cell.fill = HEADER_FILL;
    cell.font = HEADER_FONT;
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
  });

  const facultySql = `
    SELECT 
      f.id,
      f.employee_id,
      f.name,
      f.designation,
      f.reporting_manager,
      f.active,
      d.description AS department,
      s.description AS school,
      s.code AS school_code,
      a.name AS area
    FROM app.faculty f
    LEFT JOIN app.department d ON d.id = f.department_id
    LEFT JOIN app.school s ON s.id = f.school_id
    LEFT JOIN app.area a ON a.id = f.area_id
    ORDER BY f.name ASC;
  `;
  const facultyRows = await sequelize.query(facultySql, {
    type: sequelize.QueryTypes.SELECT,
  });

  const cycleConfig = cycle?.config || {};
  const activeFaculty = facultyRows.filter(r => isActiveToken(r.active, cycleConfig));

  let sr = 1;
  for (const f of activeFaculty) {
    const areaName = f.area ? f.area.trim() : '';
    const designation = f.designation ? f.designation.trim() : '';
    const designationWithArea = areaName ? `${designation} - ${areaName}` : designation;
    const facultyOf = f.school ? (f.school_code ? `${f.school} (${f.school_code})` : f.school) : '';

    ws.addRow([
      sr,
      f.employee_id || '',
      f.name || '',
      '', // DOJ gap
      designation,
      designationWithArea,
      '', // Secondary Designation gap
      facultyOf,
      f.reporting_manager || '',
      f.department || '', // Column J: Department of
      areaName,
    ]);
    sr++;
  }

  ws.views = [{ state: 'frozen', ySplit: 1 }];
  ws.autoFilter = { from: 'A1', to: `K${Math.max(1, activeFaculty.length + 1)}` };
  setColumnWidths(ws, [8, 14, 28, 12, 24, 30, 22, 28, 24, 28, 20]);
}

/**
 * Helper to set worksheet column widths.
 */
function setColumnWidths(ws, widths) {
  widths.forEach((w, idx) => {
    ws.getColumn(idx + 1).width = w;
  });
}

module.exports = {
  buildPlanningWorkbook,
  getShortAy,
};
