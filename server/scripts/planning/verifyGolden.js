#!/usr/bin/env node
// server/scripts/planning/verifyGolden.js
'use strict';

require('dotenv').config();
const { PlanCycle } = require('../../models/planning');
const { getParityGolden } = require('../../service/planning/reports/parity');
const sequelize = require('../../config/connection');

async function main() {
  const args = process.argv.slice(2);
  let cycleId = args[0] ? parseInt(args[0], 10) : null;

  if (!cycleId || isNaN(cycleId)) {
    const baseline = await PlanCycle.findOne({
      where: { is_baseline: true },
      order: [['id', 'DESC']],
    });
    if (!baseline) {
      console.error('Error: No baseline cycle found and no cycle ID specified.');
      console.error('Usage: node server/scripts/planning/verifyGolden.js [cycleId]');
      process.exit(1);
    }
    cycleId = baseline.id;
    console.log(`Found baseline cycle ID: ${cycleId} (${baseline.academic_year})`);
  } else {
    console.log(`Verifying golden parity on cycle ID: ${cycleId}`);
  }

  try {
    const res = await getParityGolden(cycleId);
    console.log('\n============================================================');
    console.log('              GOLDEN PARITY VERIFICATION REPORT             ');
    console.log('============================================================\n');

    let currentGroup = '';
    for (const chk of res.checks) {
      if (chk.group !== currentGroup) {
        currentGroup = chk.group;
        console.log(`\n--- [ ${currentGroup} ] ---`);
      }
      const mark = chk.pass ? '✓ PASS' : '✗ FAIL';
      const markPad = chk.pass ? '\x1b[32m' + mark + '\x1b[0m' : '\x1b[31m' + mark + '\x1b[0m';
      console.log(
        `${chk.label.padEnd(36)} Expected: ${String(chk.expected).padStart(6)} | Actual: ${String(chk.actual).padStart(6)} | ${markPad}`
      );
    }

    console.log('\n------------------------------------------------------------');
    console.log(`Total Checks: ${res.total_checks} | Passed: ${res.passed_checks} | Failed: ${res.total_checks - res.passed_checks}`);
    console.log('------------------------------------------------------------');

    if (res.pass) {
      console.log('\x1b[32m\n✓ ALL GOLDEN ACCEPTANCE CHECKS PASSED!\x1b[0m\n');
      process.exit(0);
    } else {
      console.log('\x1b[31m\n✗ SOME GOLDEN CHECKS FAILED.\x1b[0m\n');
      process.exit(1);
    }
  } catch (err) {
    console.error('Failed to verify golden parity:', err);
    process.exit(1);
  } finally {
    try {
      await sequelize.close();
    } catch {
      /* ignore close error */
    }
  }
}

main();
