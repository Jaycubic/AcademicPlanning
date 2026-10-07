// server/scripts/planning/ownershipCoverage.js
'use strict';

const { QueryTypes } = require('sequelize');
const sequelize = require('../../config/connection');

function parseArgs() {
  const args = process.argv.slice(2);
  let ay = null;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--ay' && args[i + 1]) {
      ay = args[i + 1].trim();
      i++;
    }
  }
  return { ay };
}

async function runCoverage() {
  try {
    let { ay } = parseArgs();

    if (!ay) {
      // Find the newest academic year in app.annexure
      const [newest] = await sequelize.query(
        `SELECT academic_year FROM app.annexure
         WHERE academic_year IS NOT NULL AND trim(academic_year) != ''
         GROUP BY academic_year
         ORDER BY academic_year DESC
         LIMIT 1`,
        { type: QueryTypes.SELECT }
      ).catch(() => []);

      ay = newest ? newest.academic_year : '2027-28';
    }

    console.log(`\n================================================================`);
    console.log(`📊 OWNERSHIP COVERAGE REPORT for Academic Year: "${ay}"`);
    console.log(`================================================================\n`);

    // A) uniqueness of ownership per course code
    const [statsA] = await sequelize.query(
      `SELECT COUNT(*) AS codes,
              COUNT(*) FILTER (WHERE n_dept = 1) AS single_department,
              COUNT(*) FILTER (WHERE n_dept > 1) AS multi_department
       FROM (
         SELECT course_code, COUNT(DISTINCT lower(trim(department))) AS n_dept
         FROM app.annexure
         WHERE academic_year = :ay
         GROUP BY course_code
       ) t`,
      { replacements: { ay }, type: QueryTypes.SELECT }
    ).catch(() => [{ codes: '0', single_department: '0', multi_department: '0' }]);

    console.log(`[A] Uniqueness of Ownership per Course Code:`);
    console.table([
      {
        'Total Codes': statsA.codes,
        'Single Department': statsA.single_department,
        'Multi Department': statsA.multi_department,
      },
    ]);

    // B) Annexure department text that does NOT match Department master
    const unmatchedDepts = await sequelize.query(
      `SELECT lower(trim(a.department)) AS dept_text, COUNT(DISTINCT a.course_code) AS courses
       FROM app.annexure a
       LEFT JOIN app.department d ON lower(trim(d.description)) = lower(trim(a.department))
       WHERE a.academic_year = :ay AND d.id IS NULL
       GROUP BY 1
       ORDER BY 2 DESC`,
      { replacements: { ay }, type: QueryTypes.SELECT }
    ).catch(() => []);

    console.log(`\n[B] Annexure Department Texts with NO Direct Master Match (Top 10):`);
    if (unmatchedDepts.length > 0) {
      console.table(unmatchedDepts.slice(0, 10));
    } else {
      console.log('  None. All Annexure department texts match the Department master.');
    }

    // C) Annexure area text that does NOT match Area master
    const unmatchedAreas = await sequelize.query(
      `SELECT lower(trim(a.area)) AS area_text, COUNT(DISTINCT a.course_code) AS courses
       FROM app.annexure a
       LEFT JOIN app.area ar ON lower(trim(ar.name)) = lower(trim(a.area))
       WHERE a.academic_year = :ay AND ar.id IS NULL
       GROUP BY 1
       ORDER BY 2 DESC`,
      { replacements: { ay }, type: QueryTypes.SELECT }
    ).catch(() => []);

    console.log(`\n[C] Annexure Area Texts with NO Direct Master Match (Top 10):`);
    if (unmatchedAreas.length > 0) {
      console.table(unmatchedAreas.slice(0, 10));
    } else {
      console.log('  None. All Annexure area texts match the Area master.');
    }

    // D) Departments that cannot reach a school
    const orphanDepts = await sequelize.query(
      `SELECT id, description FROM app.department WHERE school_id IS NULL`,
      { type: QueryTypes.SELECT }
    ).catch(() => []);

    console.log(`\n[D] Departments Without School ID:`);
    if (orphanDepts.length > 0) {
      console.table(orphanDepts);
    } else {
      console.log('  None. All departments have school_id assigned.');
    }

    // E) Disagreement: annexure.department vs department of annexure.area
    const [disagreeStats] = await sequelize.query(
      `SELECT COUNT(DISTINCT a.course_code) AS courses_with_disagreement
       FROM app.annexure a
       JOIN app.area ar ON lower(trim(ar.name)) = lower(trim(a.area))
       JOIN app.department d ON d.id = ar.department_id
       WHERE a.academic_year = :ay AND lower(trim(d.description)) <> lower(trim(a.department))`,
      { replacements: { ay }, type: QueryTypes.SELECT }
    ).catch(() => [{ courses_with_disagreement: '0' }]);

    console.log(`\n[E] Courses with Dept vs Area Disagreement:`);
    console.table([
      {
        'Courses with Disagreement': disagreeStats.courses_with_disagreement,
      },
    ]);

    // Compute verdict line
    const totalCodes = parseInt(statsA.codes || '0', 10);
    const singleDeptCodes = parseInt(statsA.single_department || '0', 10);
    const multiDeptCodes = parseInt(statsA.multi_department || '0', 10);
    const needsNameMappingTexts = unmatchedDepts.length + unmatchedAreas.length;

    const autoPct = totalCodes > 0
      ? Math.round((singleDeptCodes / totalCodes) * 100)
      : 100;

    console.log(`\n================================================================`);
    console.log(
      `Verdict: resolvable_automatically ≈ ${autoPct}% | needs_name_mapping = ${needsNameMappingTexts} texts | genuinely_ambiguous = ${multiDeptCodes} codes`
    );
    console.log(`================================================================\n`);
  } catch (err) {
    console.error('Error running ownership coverage:', err.message);
  } finally {
    await sequelize.close().catch(() => {});
  }
}

if (require.main === module) {
  runCoverage();
}

module.exports = { runCoverage };
