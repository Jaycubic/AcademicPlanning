#!/usr/bin/env node
// server/scripts/planning/diagnoseDemandLedger.js  (READ-ONLY; no writes)
// Usage: node server/scripts/planning/diagnoseDemandLedger.js --cycle 6
'use strict';
require('dotenv').config();
const { QueryTypes } = require('sequelize');
const sequelize = require('../../config/connection');
const { PlanCycle } = require('../../models/planning');

(async () => {
  const id = parseInt(process.argv[process.argv.indexOf('--cycle') + 1], 10);
  const cycle = await PlanCycle.findByPk(id);
  if (!cycle) throw new Error(`Cycle ${id} not found`);
  const ay = cycle.annexure_academic_year || cycle.academic_year;
  console.log({ cycle_ay: cycle.academic_year, annexure_academic_year: cycle.annexure_academic_year, ay_used_by_loader: ay });

  const q = (sql, r = {}) => sequelize.query(sql, { replacements: r, type: QueryTypes.SELECT });
  console.log('\n1) Distinct academic_year values (format mismatch check, e.g. "2027-28" vs "AY 2027-28")');
  console.table(await q(`SELECT academic_year, COUNT(*) n FROM app.annexurestudentcourses GROUP BY 1 ORDER BY 1`));
  console.table(await q(`SELECT academic_year, COUNT(*) n FROM app.annexure GROUP BY 1 ORDER BY 1`));

  console.log(`\n2) Ledger rows for loader AY "${ay}" by batch / source_type`);
  console.table(await q(`SELECT batch, source_type, COUNT(*) rows, COUNT(DISTINCT student_id) students, COUNT(DISTINCT course_code) courses
                         FROM app.annexurestudentcourses WHERE academic_year=:ay GROUP BY 1,2 ORDER BY 1,2`, { ay }));

  console.log('\n3) What the cycle actually holds, by source');
  console.table(await q(`SELECT o.source, COUNT(DISTINCT o.id) offerings, COUNT(s.id) sections
                         FROM app.plan_offering o LEFT JOIN app.plan_section s ON s.offering_id=o.id AND s.status='ACTIVE'
                         WHERE o.cycle_id=:id GROUP BY 1`, { id }));

  console.log('\n4) Plan cycles (id, academic_year, prior_cycle_id, status, is_baseline)');
  console.table(await q(`SELECT id, academic_year, prior_cycle_id, status, is_baseline FROM app.plan_cycle ORDER BY id`));

  console.log('\n5) Offerings across cycles by source and status');
  console.table(await q(`SELECT cycle_id, source, status, COUNT(*) n FROM app.plan_offering GROUP BY 1,2,3 ORDER BY 1,2,3`));

  console.log('\n6) StudentsMajorMinor counts by batch (total vs with major)');
  console.table(await q(`SELECT batch, COUNT(*) AS total_students,
                                COUNT(*) FILTER (WHERE major IS NOT NULL AND TRIM(major) != '') AS with_major,
                                COUNT(*) FILTER (WHERE major IS NULL OR TRIM(major) = '') AS without_major
                         FROM app.studentsmajorminor GROUP BY 1 ORDER BY 1`));

  console.log('\n7) Criteria (academic_year, enabled)');
  console.table(await q(`SELECT * FROM app.criteria ORDER BY academic_year`));

  console.log('\n8) Foundation Core Planning (check if 2026-27 data exists)');
  try {
    console.table(await q(`SELECT academic_year, COUNT(*) n FROM app.foundation_core_planning GROUP BY 1 ORDER BY 1`));
  } catch (err) {
    console.log('app.foundation_core_planning query failed:', err.message);
  }

  await sequelize.close();
})().catch(e => { console.error(e); process.exit(1); });
