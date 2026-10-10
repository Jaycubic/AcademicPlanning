#!/usr/bin/env node
// server/scripts/planning/runGoldenParity.js
'use strict';

require('dotenv').config();
const path = require('path');
const fs = require('fs');
const sequelize = require('../../config/connection');
const { PlanCycle } = require('../../models/planning');
const { compareCycleToGolden, loadFixture } = require('../../service/planning/reports/goldenParity');

function parseArgs() {
  const args = process.argv.slice(2);
  let cycleId = null;
  let goldenArg = null;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--cycle' && args[i + 1]) {
      cycleId = parseInt(args[++i], 10);
    } else if (args[i] === '--golden' && args[i + 1]) {
      goldenArg = args[++i];
    } else if (!cycleId && !isNaN(parseInt(args[i], 10))) {
      cycleId = parseInt(args[i], 10);
    }
  }

  return { cycleId, goldenArg };
}

async function main() {
  const { cycleId: argCycleId, goldenArg } = parseArgs();
  let cycleId = argCycleId;

  if (!cycleId || isNaN(cycleId)) {
    const baseline = await PlanCycle.findOne({
      where: { is_baseline: true },
      order: [['id', 'DESC']],
    });
    if (!baseline) {
      console.error('Error: No baseline cycle found and no --cycle specified.');
      console.error('Usage: node server/scripts/planning/runGoldenParity.js [--cycle <id>] [--golden <2027-28|path>]');
      process.exit(1);
    }
    cycleId = baseline.id;
    console.log(`Using baseline cycle ID: ${cycleId} (${baseline.academic_year})`);
  } else {
    console.log(`Running Golden Parity check on cycle ID: ${cycleId}`);
  }

  let customFixture = null;
  if (goldenArg) {
    if (goldenArg === '2027-28' || goldenArg === 'AY 2027-28') {
      const p = path.join(__dirname, '../../service/planning/reports/__fixtures__/golden_2027_28.json');
      if (fs.existsSync(p)) customFixture = JSON.parse(fs.readFileSync(p, 'utf8'));
    } else if (fs.existsSync(goldenArg)) {
      customFixture = JSON.parse(fs.readFileSync(goldenArg, 'utf8'));
    }
  }

  try {
    const res = await compareCycleToGolden(cycleId, customFixture);

    console.log('\n============================================================');
    console.log(`       GOLDEN STRUCTURAL PARITY REPORT (${res.academic_year || cycleId})       `);
    console.log('============================================================\n');

    for (const chk of res.checks) {
      const mark = chk.passed ? '✓ PASS' : '✗ FAIL';
      const markPad = chk.passed ? '\x1b[32m' + mark + '\x1b[0m' : '\x1b[31m' + mark + '\x1b[0m';
      console.log(
        `${chk.name.padEnd(40)} Expected: ${String(chk.expected).padStart(6)} | Actual: ${String(chk.actual).padStart(6)} | ${markPad}`
      );
    }

    console.log('\n------------------------------------------------------------');
    console.log(`Total Checks: ${res.total_checks} | Passed: ${res.passed_checks} | Failed: ${res.failed_checks}`);
    console.log('------------------------------------------------------------');

    if (res.differences && res.differences.length > 0) {
      console.log('\n\x1b[31mIdentified Parity Differences:\x1b[0m');
      for (const d of res.differences) {
        console.log(`  • ${d}`);
      }
    }

    if (res.passed) {
      console.log('\x1b[32m\n✓ ALL GOLDEN PARITY CHECKS PASSED!\x1b[0m\n');
      process.exit(0);
    } else {
      console.log('\x1b[31m\n✗ GOLDEN PARITY FAILED.\x1b[0m\n');
      process.exit(1);
    }
  } catch (err) {
    console.error('Parity execution failed:', err);
    process.exit(1);
  } finally {
    try {
      await sequelize.close();
    } catch {
      /* ignore */
    }
  }
}

if (require.main === module) {
  main();
}

module.exports = { main };
