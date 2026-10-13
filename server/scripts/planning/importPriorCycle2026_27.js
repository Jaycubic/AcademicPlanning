#!/usr/bin/env node
// server/scripts/planning/importPriorCycle2026_27.js
// Imports or seeds AY 2026-27 as baseline prior cycle and links Cycle 6.
'use strict';

require('dotenv').config();
const path = require('path');
const fs = require('fs');
const { QueryTypes } = require('sequelize');
const sequelize = require('../../config/connection');
const { PlanCycle, PlanOffering, PlanSection } = require('../../models/planning');
const { importPlanWorkbook } = require('../../service/planning/xlsxImportService');
const { parseCredits } = require('../../service/planning/normalizers');

async function main() {
  const args = process.argv.slice(2);
  let filePath = null;
  const fileIdx = args.indexOf('--file');
  if (fileIdx !== -1 && args[fileIdx + 1]) {
    filePath = path.resolve(process.cwd(), args[fileIdx + 1]);
  }

  // Common locations if not specified
  if (!filePath || !fs.existsSync(filePath)) {
    const candidates = [
      path.resolve(process.cwd(), 'server/scripts/planning/Academic Planning - AY 2026-27.xlsx'),
      path.resolve(process.cwd(), 'server/scripts/planning/Academic Planning AY 2026-27.xlsx'),
      path.resolve(process.cwd(), 'Academic Planning - AY 2026-27.xlsx'),
      path.resolve(process.cwd(), 'Academic Planning AY 2026-27.xlsx'),
      '/opt/View/AcademicPlanning/Academic Planning - AY 2026-27.xlsx',
      '/opt/View/AcademicPlanning/Academic Planning AY 2026-27.xlsx',
    ];
    for (const c of candidates) {
      if (fs.existsSync(c)) {
        filePath = c;
        break;
      }
    }
  }

  let priorCycleId = null;

  if (filePath && fs.existsSync(filePath)) {
    console.log(`[importPriorCycle] Found Excel file: ${filePath}`);
    console.log('[importPriorCycle] Importing into database as baseline...');
    const result = await importPlanWorkbook({
      filePath,
      academicYear: 'AY 2026-27',
      asBaseline: true,
    });
    priorCycleId = result.cycleId;
    console.log(`[importPriorCycle] Successfully imported cycle ID ${priorCycleId} from XLSX (${result.offeringsCount} offerings, ${result.sectionsCount} sections).`);
  } else {
    console.log('[importPriorCycle] No Excel file found at candidate paths.');
    console.log('[importPriorCycle] Checking app.foundation_core_planning for AY 2026-27 data...');

    const [fcpCheck] = await sequelize.query(
      `SELECT COUNT(*) AS total FROM app.foundation_core_planning WHERE academic_year IN ('AY 2026-27', '2026-27')`,
      { type: QueryTypes.SELECT }
    );
    const fcpTotal = parseInt(fcpCheck?.total || '0', 10);

    if (fcpTotal > 0) {
      console.log(`[importPriorCycle] Found ${fcpTotal} rows in app.foundation_core_planning for AY 2026-27. Seeding baseline cycle...`);

      const t = await sequelize.transaction();
      try {
        let cycle = await PlanCycle.findOne({
          where: { academic_year: 'AY 2026-27 (BASELINE)' },
          transaction: t,
        });

        if (!cycle) {
          cycle = await PlanCycle.create({
            academic_year: 'AY 2026-27 (BASELINE)',
            annexure_academic_year: '2026-27',
            status: 'LOCKED',
            is_baseline: true,
            default_capacity: 40,
            min_tail_ratio: 0.75,
            sectioning_strategy: 'FILL_THEN_REBALANCE',
            workload_credits_per_faculty: 12,
            locked_at: new Date(),
          }, { transaction: t });
        } else {
          await PlanOffering.destroy({ where: { cycle_id: cycle.id }, transaction: t });
        }

        priorCycleId = cycle.id;

        const rows = await sequelize.query(
          `SELECT * FROM app.foundation_core_planning WHERE academic_year IN ('AY 2026-27', '2026-27') ORDER BY id ASC`,
          { type: QueryTypes.SELECT, transaction: t }
        );

        const grouped = new Map();
        for (const r of rows) {
          const b = r.batch ? String(r.batch).trim() : '';
          const sem = r.semester ? String(r.semester).trim() : '';
          const code = r.course_code ? String(r.course_code).trim().toUpperCase() : '';
          if (!b || !code) continue;
          const key = `${b}|${sem}|${code}`;
          if (!grouped.has(key)) {
            grouped.set(key, {
              batch: b,
              semester: sem,
              course_code: code,
              course_title: r.course_title || code,
              credits: parseCredits(r.credits) || 3.0,
              area: r.area || 'Foundation Core',
              department: r.department || null,
              school: r.school || null,
              sections: [],
            });
          }
          grouped.get(key).sections.push({
            capacity: r.capacity ? parseInt(r.capacity, 10) : 40,
            section_id: r.section_id || null,
          });
        }

        let offCount = 0;
        let secCount = 0;
        for (const grp of grouped.values()) {
          const offering = await PlanOffering.create({
            cycle_id: cycle.id,
            batch: grp.batch,
            semester: grp.semester,
            course_code: grp.course_code,
            course_title: grp.course_title,
            credits: grp.credits,
            area: grp.area,
            department: grp.department,
            school: grp.school,
            source: 'FOUNDATION_CORE_PLANNING',
            status: 'ACTIVE',
            capacity_resolved: grp.sections[0]?.capacity || 40,
          }, { transaction: t });
          offCount++;

          for (let sIdx = 0; sIdx < grp.sections.length; sIdx++) {
            const sec = grp.sections[sIdx];
            await PlanSection.create({
              cycle_id: cycle.id,
              offering_id: offering.id,
              seq: sIdx + 1,
              section_id: sec.section_id || `${grp.batch}-${grp.semester}-${grp.course_code}-${sIdx + 1}`,
              capacity: sec.capacity,
              enrolled: 0,
              source: 'FOUNDATION_CORE_PLANNING',
              status: 'ACTIVE',
            }, { transaction: t });
            secCount++;
          }
        }

        await t.commit();
        console.log(`[importPriorCycle] Created baseline cycle ID ${priorCycleId} with ${offCount} offerings and ${secCount} sections from foundation_core_planning.`);
      } catch (err) {
        await t.rollback();
        throw err;
      }
    } else {
      console.error('\n[importPriorCycle] ERROR: Neither Excel workbook nor foundation_core_planning rows found for 2026-27.');
      console.error('Please specify the path to "Academic Planning - AY 2026-27.xlsx":');
      console.error('  node server/scripts/planning/importPriorCycle2026_27.js --file <path-to-xlsx>\n');
      process.exit(1);
    }
  }

  // Link Cycle 6 to this prior cycle
  if (priorCycleId) {
    const [updateCount] = await sequelize.query(
      `UPDATE app.plan_cycle SET prior_cycle_id = :priorCycleId WHERE id = 6`,
      { replacements: { priorCycleId }, type: QueryTypes.UPDATE }
    );
    console.log(`[importPriorCycle] Linked cycle 6 to prior_cycle_id = ${priorCycleId} (rows updated: ${updateCount}).`);

    // Verify
    const updatedCycle6 = await PlanCycle.findByPk(6);
    console.log('[importPriorCycle] Cycle 6 state:', {
      id: updatedCycle6.id,
      academic_year: updatedCycle6.academic_year,
      prior_cycle_id: updatedCycle6.prior_cycle_id,
      status: updatedCycle6.status,
    });
  }

  await sequelize.close();
}

main().catch((err) => {
  console.error('[importPriorCycle] Failed:', err);
  process.exit(1);
});
