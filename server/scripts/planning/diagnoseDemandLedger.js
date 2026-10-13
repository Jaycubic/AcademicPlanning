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
  await sequelize.close();
})().catch(e => { console.error(e); process.exit(1); });