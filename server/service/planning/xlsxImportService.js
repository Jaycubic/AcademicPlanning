// server/service/planning/xlsxImportService.js
'use strict';

const ExcelJS = require('exceljs');
const sequelize = require('../../config/connection');
const {
  PlanCycle,
  PlanOffering,
  PlanSection,
  PlanSectionFaculty,
  PlanCourseOwner,
} = require('../../models/planning');
const Department = require('../../models/Department');
const School = require('../../models/School');
const Area = require('../../models/Area');

const { normalizeSemester, normalizeAttribute, parseCredits, parseCapacity } = require('./normalizers');
const { DEFAULT_CONFIG } = require('./planningConfig');
const { buildFacultyIndex } = require('./facultyLinker');
const { logAudit } = require('./auditLogger');

function cleanCellValue(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') {
    if ('result' in v && v.result !== undefined) return String(v.result).trim();
    if (v.text !== undefined) return String(v.text).trim();
    if (Array.isArray(v.richText)) {
      return v.richText.map(t => t.text || '').join('').trim();
    }
  }
  return String(v).trim();
}

/**
 * Imports Academic Planning Excel workbook into database as baseline or draft cycle.
 * @param {object} params
 * @param {string} params.filePath - Local path to .xlsx file
 * @param {string} params.academicYear - Academic year label (e.g. 'AY 2027-28')
 * @param {boolean} [params.asBaseline=false] - Whether to create an immutable baseline copy
 * @param {string} [params.annexureAcademicYear]
 * @param {object} [params.user] - req.user
 * @returns {Promise<object>} import report
 */
async function importPlanWorkbook({ filePath, academicYear, asBaseline = false, annexureAcademicYear, user }) {
  if (!filePath) {
    const err = new Error('filePath is required');
    err.code = 'VALIDATION_ERROR';
    err.http = 400;
    throw err;
  }

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(filePath);

  // Find sheet where A1 = 'Academic Year' and B1 = 'Batch'
  let worksheet = null;
  for (const ws of workbook.worksheets) {
    const a1 = cleanCellValue(ws.getCell('A1').value).toLowerCase();
    const b1 = cleanCellValue(ws.getCell('B1').value).toLowerCase();
    if (a1.includes('academic year') && b1.includes('batch')) {
      worksheet = ws;
      break;
    }
  }

  if (!worksheet) {
    // Fallback to sheet name
    worksheet = workbook.getWorksheet('Academic Planning AY 2027-28') || workbook.worksheets[0];
  }

  if (!worksheet) {
    const err = new Error('Could not find valid Academic Planning worksheet in workbook');
    err.code = 'INVALID_WORKBOOK';
    err.http = 400;
    throw err;
  }

  // Preload org lookups & faculty linker
  const [departments, schools, areas, facultyLinker, existingOwners] = await Promise.all([
    Department.findAll({ raw: true }),
    School.findAll({ raw: true }),
    Area.findAll({ raw: true }),
    buildFacultyIndex(),
    PlanCourseOwner.findAll({ raw: true }),
  ]);

  const deptMap = new Map();
  for (const d of departments) {
    if (d.description) deptMap.set(d.description.trim().toLowerCase(), d);
  }

  const schoolMap = new Map();
  for (const s of schools) {
    if (s.description) schoolMap.set(s.description.trim().toLowerCase(), s);
  }

  const areaMap = new Map();
  for (const a of areas) {
    if (a.name) areaMap.set(a.name.trim().toLowerCase(), a);
  }

  const ownerCodes = new Set(existingOwners.map(o => o.course_code.toUpperCase()));

  const targetCycleAy = asBaseline
    ? `${academicYear || 'AY 2027-28'} (XLSX BASELINE)`
    : (academicYear || 'AY 2027-28');

  const t = await sequelize.transaction();

  try {
    let cycle = await PlanCycle.findOne({
      where: { academic_year: targetCycleAy },
      transaction: t,
    });

    if (!cycle) {
      cycle = await PlanCycle.create(
        {
          academic_year: targetCycleAy,
          annexure_academic_year: annexureAcademicYear || academicYear || 'AY 2027-28',
          status: asBaseline ? 'LOCKED' : 'DRAFT',
          is_baseline: asBaseline,
          default_capacity: 40,
          min_tail_ratio: 0.75,
          sectioning_strategy: 'FILL_THEN_REBALANCE',
          workload_credits_per_faculty: 12,
          config: DEFAULT_CONFIG,
          created_by: user?.userId ? parseInt(user.userId, 10) : null,
          locked_at: asBaseline ? new Date() : null,
          locked_by: asBaseline && user?.userId ? parseInt(user.userId, 10) : null,
        },
        { transaction: t }
      );
    } else {
      // Clear existing offerings for this cycle if re-importing
      await PlanOffering.destroy({
        where: { cycle_id: cycle.id },
        transaction: t,
      });
    }

    let rowsRead = 0;
    let blankCapacityCount = 0;
    let rowsWithoutSectionId = 0;
    const unresolvedOwnerCodes = new Set();
    const unlinkedFacultyNames = new Set();

    // Group rows by offering key: (batch, canonicalSemester, course_code)
    const offeringMap = new Map();

    worksheet.eachRow((row, rowNumber) => {
      if (rowNumber === 1) return; // Header

      const courseCode = cleanCellValue(row.getCell(4).value).toUpperCase();
      if (!courseCode) return;

      rowsRead++;

      const batch = cleanCellValue(row.getCell(2).value);
      const rawSemester = cleanCellValue(row.getCell(3).value);
      const parsedSem = normalizeSemester(rawSemester);
      const canonicalSemester = parsedSem.label || rawSemester;

      const courseTitle = cleanCellValue(row.getCell(5).value) || courseCode;
      const creditsNum = parseCredits(cleanCellValue(row.getCell(6).value)) || 0;
      const rawSectionId = cleanCellValue(row.getCell(7).value);
      const rawCapacity = cleanCellValue(row.getCell(8).value);

      const majorAttr = normalizeAttribute(cleanCellValue(row.getCell(9).value));
      const minorAttr = normalizeAttribute(cleanCellValue(row.getCell(10).value));

      const area = cleanCellValue(row.getCell(11).value) || '-';
      const department = cleanCellValue(row.getCell(12).value) || '-';
      const school = cleanCellValue(row.getCell(13).value) || '-';

      const pfType = cleanCellValue(row.getCell(14).value) || 'Regular';
      const pfName = cleanCellValue(row.getCell(15).value);
      const pfCredits = parseCredits(cleanCellValue(row.getCell(16).value));

      const sfName = cleanCellValue(row.getCell(17).value);
      const sfType = cleanCellValue(row.getCell(18).value) || 'Regular';
      const sfCredits = parseCredits(cleanCellValue(row.getCell(19).value));

      const remark = cleanCellValue(row.getCell(20).value);

      if (!rawSectionId) {
        rowsWithoutSectionId++;
      }

      const parsedCap = parseCapacity(rawCapacity);
      if (!parsedCap) {
        blankCapacityCount++;
      }

      // Check owner resolution
      const deptObj = deptMap.get(department.toLowerCase());
      const schoolObj = schoolMap.get(school.toLowerCase());
      const areaObj = areaMap.get(area.toLowerCase());

      const department_id = deptObj ? deptObj.id : null;
      const school_id = schoolObj ? schoolObj.id : (deptObj ? deptObj.school_id : null);
      const area_id = areaObj ? areaObj.id : null;

      if (!department_id || !school_id) {
        unresolvedOwnerCodes.add(courseCode);
      }

      // First occurrence of course code upserts plan_course_owner if not exists
      if (!ownerCodes.has(courseCode)) {
        ownerCodes.add(courseCode);
        PlanCourseOwner.upsert({
          course_code: courseCode,
          area,
          department,
          school,
          department_id,
          school_id,
          area_id,
          source: 'XLSX',
          updated_at: new Date(),
        }, { transaction: t });
      }

      const offeringKey = `${batch}|${canonicalSemester}|${courseCode}`;
      if (!offeringMap.has(offeringKey)) {
        offeringMap.set(offeringKey, {
          cycle_id: cycle.id,
          batch,
          semester: canonicalSemester,
          semester_unit: parsedSem.unit,
          semester_no: parsedSem.no,
          course_code: courseCode,
          course_title: courseTitle,
          credits: creditsNum,
          area,
          department,
          school,
          department_id,
          school_id,
          major_attribute: majorAttr,
          minor_attribute: minorAttr,
          demand_count: 0,
          source: 'XLSX',
          flags: {},
          sections: [],
        });
      }

      const off = offeringMap.get(offeringKey);

      // Section letters parsing
      let letters = null;
      let isMerged = false;
      let mergedLetters = null;

      if (rawSectionId) {
        const m = /(SEM|TERM|T)\d+([A-Z]*)$/.exec(rawSectionId.trim().toUpperCase());
        if (m && m[2]) {
          letters = m[2];
          const tokens = letters.match(/([A-Z])\1*/g) || [];
          if (tokens.length >= 2) {
            isMerged = true;
            mergedLetters = tokens;
          }
        }
      }

      // Faculty linking
      const facultyAssignments = [];

      // Primary faculty
      if (pfName) {
        const isTbd = pfName.toUpperCase() === 'TBD';
        const linkRes = isTbd ? { faculty_id: null, is_tbd: true } : facultyLinker.link(pfName, { departmentId: department_id });
        if (!isTbd && !linkRes.faculty_id) {
          unlinkedFacultyNames.add(pfName);
        }
        facultyAssignments.push({
          role: 'PRIMARY',
          faculty_id: linkRes.faculty_id,
          faculty_name_raw: pfName,
          is_tbd: isTbd,
          employment_type: pfType,
          credits: isNaN(pfCredits) ? creditsNum : pfCredits,
        });
      }

      // Secondary faculty
      if (sfName) {
        const isTbd = sfName.toUpperCase() === 'TBD';
        const linkRes = isTbd ? { faculty_id: null, is_tbd: true } : facultyLinker.link(sfName, { departmentId: department_id });
        if (!isTbd && !linkRes.faculty_id) {
          unlinkedFacultyNames.add(sfName);
        }
        facultyAssignments.push({
          role: 'SECONDARY',
          faculty_id: linkRes.faculty_id,
          faculty_name_raw: sfName,
          is_tbd: isTbd,
          employment_type: sfType,
          credits: isNaN(sfCredits) ? 0 : sfCredits,
        });
      }

      off.sections.push({
        seq: off.sections.length + 1,
        section_id: rawSectionId ? rawSectionId.trim() : null,
        section_letters: letters,
        merged_letters: mergedLetters,
        is_merged: isMerged,
        capacity: parsedCap ? parsedCap.capacity : 40,
        enrolled: 0,
        major_attribute: majorAttr !== off.major_attribute ? majorAttr : null,
        minor_attribute: minorAttr !== off.minor_attribute ? minorAttr : null,
        remark: remark || null,
        source: 'XLSX',
        locked: false,
        status: 'ACTIVE',
        faculty: facultyAssignments,
      });
    });

    // Bulk insert offerings and sections in chunks
    let totalSectionsCount = 0;
    const allOfferings = Array.from(offeringMap.values());

    for (const off of allOfferings) {
      const createdOffering = await PlanOffering.create(
        {
          cycle_id: off.cycle_id,
          batch: off.batch,
          semester: off.semester,
          semester_unit: off.semester_unit,
          semester_no: off.semester_no,
          course_code: off.course_code,
          course_title: off.course_title,
          credits: off.credits,
          area: off.area,
          department: off.department,
          school: off.school,
          department_id: off.department_id,
          school_id: off.school_id,
          major_attribute: off.major_attribute,
          minor_attribute: off.minor_attribute,
          demand_count: 0,
          source: 'XLSX',
          flags: off.flags,
        },
        { transaction: t }
      );

      for (const sec of off.sections) {
        const createdSection = await PlanSection.create(
          {
            cycle_id: off.cycle_id,
            offering_id: createdOffering.id,
            batch: off.batch,
            semester: off.semester,
            course_code: off.course_code,
            seq: sec.seq,
            section_id: sec.section_id,
            section_letters: sec.section_letters,
            merged_letters: sec.merged_letters,
            is_merged: sec.is_merged,
            capacity: sec.capacity,
            enrolled: 0,
            major_attribute: sec.major_attribute,
            minor_attribute: sec.minor_attribute,
            remark: sec.remark,
            source: 'XLSX',
            locked: false,
            status: 'ACTIVE',
          },
          { transaction: t }
        );
        totalSectionsCount++;

        for (const f of sec.faculty) {
          await PlanSectionFaculty.create(
            {
              section_pk: createdSection.id,
              role: f.role,
              faculty_id: f.faculty_id,
              faculty_name_raw: f.faculty_name_raw,
              is_tbd: f.is_tbd,
              employment_type: f.employment_type,
              credits: f.credits,
              assigned_by: user?.userId ? parseInt(user.userId, 10) : null,
            },
            { transaction: t }
          );
        }
      }
    }

    if (asBaseline) {
      cycle.status = 'LOCKED';
      cycle.locked_at = new Date();
      cycle.locked_by = user?.userId ? parseInt(user.userId, 10) : null;
      await cycle.save({ transaction: t });
    }

    await t.commit();

    const report = {
      cycle_id: cycle.id,
      academic_year: cycle.academic_year,
      rows_read: rowsRead,
      offerings: allOfferings.length,
      sections: totalSectionsCount,
      rows_without_section_id: rowsWithoutSectionId,
      blank_capacity: blankCapacityCount,
      unresolved_owners_count: unresolvedOwnerCodes.size,
      unresolved_owners: Array.from(unresolvedOwnerCodes),
      unlinked_faculty_count: unlinkedFacultyNames.size,
      unlinked_faculty_distinct: Array.from(unlinkedFacultyNames),
    };

    await logAudit({
      cycleId: cycle.id,
      entity: 'CYCLE',
      entityId: cycle.id,
      action: 'XLSX_IMPORT',
      after: {
        rows_read: rowsRead,
        offerings: allOfferings.length,
        sections: totalSectionsCount,
        asBaseline,
      },
      user,
    });

    return report;
  } catch (err) {
    await t.rollback();
    console.error('[xlsxImportService.importPlanWorkbook] Failed:', err);
    throw err;
  }
}

module.exports = {
  importPlanWorkbook,
  cleanCellValue,
};
