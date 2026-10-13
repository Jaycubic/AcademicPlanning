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
  let diffFile = null;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--cycle' && args[i + 1]) {
      cycleId = parseInt(args[++i], 10);
    } else if (args[i] === '--golden' && args[i + 1]) {
      goldenArg = args[++i];
    } else if (args[i] === '--diff' && args[i + 1]) {
      diffFile = args[++i];
    } else if (!cycleId && !isNaN(parseInt(args[i], 10))) {
      cycleId = parseInt(args[i], 10);
    }
  }

  return { cycleId, goldenArg, diffFile };
}

/**
 * Phase 6: Generates a row-level CSV diff of golden vs generated offerings.
 * Rows are keyed by (batch, semester, course_code).
 * Columns: batch, semester, course_code, in_golden, in_generated, golden_sections, generated_sections, source, diff_status
 *
 * @param {number} cycleId
 * @param {object} goldenFixture - The loaded golden fixture
 * @param {string} outputPath - Path to write the CSV file
 */
async function generateRowLevelDiff(cycleId, goldenFixture, outputPath) {
  // 1. Load generated offerings from DB
  const generatedRows = await sequelize.query(
    `SELECT po.batch, po.semester, po.course_code, po.source, po.demand_basis,
            COUNT(ps.id) AS section_count
     FROM app.plan_offering po
     LEFT JOIN app.plan_section ps ON ps.offering_id = po.id AND ps.status = 'ACTIVE'
     WHERE po.cycle_id = :cycleId AND po.status = 'ACTIVE'
     GROUP BY po.batch, po.semester, po.course_code, po.source, po.demand_basis
     ORDER BY po.batch, po.semester, po.course_code`,
    { replacements: { cycleId }, type: sequelize.QueryTypes.SELECT }
  );

  // 2. Build generated index
  const generatedIndex = new Map();
  for (const row of generatedRows) {
    const key = `${(row.batch || '').trim()}|${(row.semester || '').trim()}|${(row.course_code || '').trim().toUpperCase()}`;
    generatedIndex.set(key, {
      sections: parseInt(row.section_count || '0', 10),
      source: row.source || 'UNKNOWN',
      demandBasis: row.demand_basis || null,
    });
  }

  // 3. Build golden index from fixture
  const goldenIndex = new Map();
  if (goldenFixture) {
    // Try offerings array in fixture
    const goldenOfferings = goldenFixture.offerings || goldenFixture.rows || [];
    for (const row of goldenOfferings) {
      const batch = String(row.batch || '').trim();
      const semester = String(row.semester || '').trim();
      const courseCode = String(row.course_code || row.courseCode || '').trim().toUpperCase();
      const key = `${batch}|${semester}|${courseCode}`;
      const sections = row.section_count || row.sections || row.sectionCount || 0;
      goldenIndex.set(key, {
        sections: parseInt(sections, 10) || 0,
      });
    }
  }

  // 4. Compute union of all keys
  const allKeys = new Set([...generatedIndex.keys(), ...goldenIndex.keys()]);

  // 5. Build diff rows
  const diffRows = [];
  for (const key of allKeys) {
    const [batch, semester, courseCode] = key.split('|');
    const gen = generatedIndex.get(key);
    const gol = goldenIndex.get(key);

    const inGolden = gol ? 'YES' : 'NO';
    const inGenerated = gen ? 'YES' : 'NO';
    const goldenSections = gol ? gol.sections : 0;
    const generatedSections = gen ? gen.sections : 0;
    const source = gen ? gen.source : '';
    const demandBasis = gen ? (gen.demandBasis || '') : '';

    let diffStatus;
    if (gol && gen) {
      diffStatus = goldenSections === generatedSections ? 'MATCH' : 'SECTION_DIFF';
    } else if (gol && !gen) {
      diffStatus = 'MISSING_FROM_GENERATED';
    } else {
      diffStatus = 'EXTRA_IN_GENERATED';
    }

    diffRows.push({
      batch,
      semester,
      course_code: courseCode,
      in_golden: inGolden,
      in_generated: inGenerated,
      golden_sections: goldenSections,
      generated_sections: generatedSections,
      source,
      demand_basis: demandBasis,
      diff_status: diffStatus,
    });
  }

  // Sort by batch, semester, course_code
  diffRows.sort((a, b) => {
    const r = a.batch.localeCompare(b.batch);
    if (r !== 0) return r;
    const s = a.semester.localeCompare(b.semester);
    if (s !== 0) return s;
    return a.course_code.localeCompare(b.course_code);
  });

  // 6. Build per-batch summary
  const batchSummary = new Map();
  for (const row of diffRows) {
    if (!batchSummary.has(row.batch)) {
      batchSummary.set(row.batch, { total: 0, match: 0, section_diff: 0, missing: 0, extra: 0 });
    }
    const bs = batchSummary.get(row.batch);
    bs.total++;
    if (row.diff_status === 'MATCH') bs.match++;
    else if (row.diff_status === 'SECTION_DIFF') bs.section_diff++;
    else if (row.diff_status === 'MISSING_FROM_GENERATED') bs.missing++;
    else if (row.diff_status === 'EXTRA_IN_GENERATED') bs.extra++;
  }

  // 7. Write CSV
  const headers = ['batch', 'semester', 'course_code', 'in_golden', 'in_generated', 'golden_sections', 'generated_sections', 'source', 'demand_basis', 'diff_status'];
  const csvLines = [headers.join(',')];
  for (const row of diffRows) {
    csvLines.push(headers.map(h => {
      const val = String(row[h] ?? '');
      // Escape CSV values containing commas or quotes
      if (val.includes(',') || val.includes('"') || val.includes('\n')) {
        return `"${val.replace(/"/g, '""')}"`;
      }
      return val;
    }).join(','));
  }

  // Append batch summary
  csvLines.push('');
  csvLines.push('# Per-batch summary');
  csvLines.push('batch,total_offerings,match,section_diff,missing_from_generated,extra_in_generated');
  for (const [batch, bs] of [...batchSummary.entries()].sort()) {
    csvLines.push(`${batch},${bs.total},${bs.match},${bs.section_diff},${bs.missing},${bs.extra}`);
  }

  // Write file
  fs.writeFileSync(outputPath, csvLines.join('\n'), 'utf8');

  // Print summary to console
  console.log(`\n--- Row-level diff summary (${diffRows.length} total rows) ---`);
  const matchCount = diffRows.filter(r => r.diff_status === 'MATCH').length;
  const secDiffCount = diffRows.filter(r => r.diff_status === 'SECTION_DIFF').length;
  const missingCount = diffRows.filter(r => r.diff_status === 'MISSING_FROM_GENERATED').length;
  const extraCount = diffRows.filter(r => r.diff_status === 'EXTRA_IN_GENERATED').length;

  console.log(`  MATCH:                   ${matchCount}`);
  console.log(`  SECTION_DIFF:            ${secDiffCount}`);
  console.log(`  MISSING_FROM_GENERATED:  ${missingCount}`);
  console.log(`  EXTRA_IN_GENERATED:      ${extraCount}`);
  console.log(`  Diff written to:         ${outputPath}\n`);

  return { total: diffRows.length, matchCount, secDiffCount, missingCount, extraCount };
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

  // Source mix check (Phase 2 / Defect D6)
  const [sourceCounts] = await sequelize.query(
    `SELECT 
       COUNT(*) FILTER (WHERE source = 'DEMAND') AS demand_offerings,
       COUNT(*) FILTER (WHERE source = 'COPY_FORWARD') AS copy_forward_offerings,
       COUNT(*) FILTER (WHERE source NOT IN ('DEMAND', 'COPY_FORWARD')) AS other_offerings
     FROM app.plan_offering
     WHERE cycle_id = :cycleId AND status = 'ACTIVE'`,
    { replacements: { cycleId }, type: sequelize.QueryTypes.SELECT }
  );
  const demCount = parseInt(sourceCounts?.demand_offerings || '0', 10);
  const cpyCount = parseInt(sourceCounts?.copy_forward_offerings || '0', 10);
  const othCount = parseInt(sourceCounts?.other_offerings || '0', 10);
  const sourcePass = demCount > 0 && cpyCount > 0;

  const acceptanceRows = [
    { label: 'Generation', passed: genStatusPass, detail: `Status: ${cycle.status}` },
    { label: 'Source mix', passed: sourcePass, detail: `DEMAND: ${demCount}, COPY_FORWARD: ${cpyCount}, OTHER: ${othCount}` },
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
    goldenFixture: customFixture,
  };
}

async function main() {
  const { cycleId: argCycleId, goldenArg, diffFile } = parseArgs();
  let cycleId = argCycleId;

  if (!cycleId || isNaN(cycleId)) {
    const baseline = await PlanCycle.findOne({
      where: { is_baseline: true },
      order: [['id', 'DESC']],
    });
    if (!baseline) {
      console.error('Error: No baseline cycle found and no --cycle specified.');
      console.error('Usage: node server/scripts/planning/runGenerationAcceptance.js --cycle <ID> --golden 2027-28 [--diff <output.csv>]');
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

    // Phase 6: Row-level diff output
    if (diffFile && result.goldenFixture) {
      await generateRowLevelDiff(cycleId, result.goldenFixture, diffFile);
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
  generateRowLevelDiff,
  main,
};
