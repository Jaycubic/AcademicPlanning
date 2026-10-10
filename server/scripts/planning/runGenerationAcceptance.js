#!/usr/bin/env node
// server/scripts/planning/runGenerationAcceptance.js
'use strict';

require('dotenv').config();
const path = require('path');
const fs = require('fs');
const sequelize = require('../../config/connection');
const { PlanCycle } = require('../../models/planning');
const { compareCycleToGolden } = require('../../service/planning/reports/goldenParity');
const { getTimetableReadiness } = require('../../service/planning/reports/timetableReadiness');
const { getCurrentPlanSummary } = require('../../service/planning/reports/currentPlanSummary');

function parseArgs() {
  const args = process.argv.slice(2);
  let cycleId = null;
  let goldenArg = '2027-28';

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

async function runAcceptance(cycleId, goldenArg = '2027-28') {
  // 1. Verify cycle exists
  const cycle = await PlanCycle.findByPk(cycleId);
  if (!cycle) {
    throw new Error(`Cycle ${cycleId} not found in database.`);
  }

  // 2. Verify generation status
  const validStatuses = ['SECTIONED', 'FACULTY_ENTRY', 'UNDER_REVIEW', 'LOCKED'];
  const genStatusPass = validStatuses.includes(cycle.status);

  // 3. Load summary
  const summary = await getCurrentPlanSummary(cycleId);

  // 4. Run golden parity
  let customFixture = null;
  if (goldenArg) {
    if (goldenArg === '2027-28' || goldenArg === 'AY 2027-28') {
      const p = path.join(__dirname, '../../service/planning/reports/__fixtures__/golden_2027_28.json');
      if (fs.existsSync(p)) customFixture = JSON.parse(fs.readFileSync(p, 'utf8'));
    } else if (fs.existsSync(goldenArg)) {
      customFixture = JSON.parse(fs.readFileSync(goldenArg, 'utf8'));
    }
  }

  const parityRes = await compareCycleToGolden(cycleId, customFixture);

  // 5. Run timetable readiness
  const timetableRes = await getTimetableReadiness(cycleId);
  const timetablePass = timetableRes.overall_status !== 'ACTION_REQUIRED';

  // 6. Aggregate check outcomes
  const findCheck = (name) => parityRes.checks.find(c => c.name === name);

  const sectionsCheck = findCheck('section_rows');
  const offeringsCheck = findCheck('unique_offerings');
  const coursesCheck = findCheck('unique_courses');
  const creditsCheck = findCheck('total_credits');

  const schoolChecks = parityRes.checks.filter(c => c.name.startsWith('School') || (customFixture?.school_summary?.some(s => c.name.startsWith(s.school))));
  const schoolPass = schoolChecks.every(c => c.passed);

  const deptChecks = parityRes.checks.filter(c => customFixture?.department_summary?.some(d => c.name.startsWith(d.department)));
  const deptPass = deptChecks.every(c => c.passed);

  const suffChecks = parityRes.checks.filter(c => c.name.startsWith('faculty_sufficiency'));
  const suffPass = suffChecks.every(c => c.passed);

  const distChecks = parityRes.checks.filter(c => c.name.startsWith('Capacity') || c.name.startsWith('SectionCount'));
  const distPass = distChecks.length === 0 || distChecks.every(c => c.passed);

  const acceptanceRows = [
    { label: 'Generation', passed: genStatusPass, detail: `Status: ${cycle.status}` },
    {
      label: 'Sections',
      passed: sectionsCheck ? sectionsCheck.passed : false,
      detail: sectionsCheck ? `${sectionsCheck.actual} / ${sectionsCheck.expected}` : '',
    },
    {
      label: 'Offerings',
      passed: offeringsCheck ? offeringsCheck.passed : false,
      detail: offeringsCheck ? `${offeringsCheck.actual} / ${offeringsCheck.expected}` : '',
    },
    {
      label: 'Unique courses',
      passed: coursesCheck ? coursesCheck.passed : false,
      detail: coursesCheck ? `${coursesCheck.actual} / ${coursesCheck.expected}` : '',
    },
    {
      label: 'Credits',
      passed: creditsCheck ? creditsCheck.passed : false,
      detail: creditsCheck ? `${creditsCheck.actual} / ${creditsCheck.expected}` : '',
    },
    { label: 'School summary', passed: schoolPass, detail: `${schoolChecks.filter(c => c.passed).length}/${schoolChecks.length} matched` },
    { label: 'Department summary', passed: deptPass, detail: `${deptChecks.filter(c => c.passed).length}/${deptChecks.length} matched` },
    { label: 'Faculty sufficiency', passed: suffPass, detail: `${suffChecks.filter(c => c.passed).length}/${suffChecks.length} matched` },
    { label: 'Section distribution', passed: distPass, detail: `${distChecks.filter(c => c.passed).length}/${distChecks.length || 1} matched` },
    { label: 'Timetable readiness', passed: timetablePass, detail: timetableRes.overall_status },
  ];

  const overallPass = acceptanceRows.every(r => r.passed);

  return {
    cycle_id: cycleId,
    academic_year: cycle.academic_year,
    overall_pass: overallPass,
    rows: acceptanceRows,
    summary,
    parity: parityRes,
    timetable: timetableRes,
  };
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
      console.error('Usage: node server/scripts/planning/runGenerationAcceptance.js --cycle <ID> --golden 2027-28');
      process.exit(1);
    }
    cycleId = baseline.id;
    console.log(`Using baseline cycle ID: ${cycleId} (${baseline.academic_year})`);
  }

  try {
    const result = await runAcceptance(cycleId, goldenArg);

    console.log('\n============================================================');
    console.log(`     Academic Planning Acceptance — ${result.academic_year}     `);
    console.log('============================================================\n');

    for (const r of result.rows) {
      const mark = r.passed ? 'PASS' : 'FAIL';
      const markColor = r.passed ? '\x1b[32m' + mark + '\x1b[0m' : '\x1b[31m' + mark + '\x1b[0m';
      const detailStr = r.detail ? ` ${r.detail}` : '';
      console.log(`${r.label.padEnd(23)} ${markColor}${detailStr}`);
    }

    console.log('\n------------------------------------------------------------');
    if (result.overall_pass) {
      console.log('\x1b[32mOVERALL: PASS\x1b[0m\n');
      process.exit(0);
    } else {
      console.log('\x1b[31mOVERALL: FAIL\x1b[0m\n');
      process.exit(1);
    }
  } catch (err) {
    console.error('Acceptance execution failed:', err);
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

module.exports = {
  runAcceptance,
  main,
};
