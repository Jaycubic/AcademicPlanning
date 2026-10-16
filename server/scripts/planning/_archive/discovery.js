// server/scripts/planning/discovery.js
'use strict';

/**
 * Task 0: Planning Engine Data Discovery Script
 * Run on server: node server/scripts/planning/discovery.js > server/scripts/planning/out/discovery_report.md
 * Never prints emails or personal names (counts and aggregates only).
 */

const { QueryTypes } = require('sequelize');
const sequelize = require('../../config/connection');

function toMarkdownTable(rows, headers) {
  if (!rows || rows.length === 0) {
    return '_No data found_\n';
  }
  const cols = headers || Object.keys(rows[0]);
  const headerLine = `| ${cols.join(' | ')} |`;
  const sepLine = `| ${cols.map(() => '---').join(' | ')} |`;
  const dataLines = rows.map(r => `| ${cols.map(c => (r[c] !== null && r[c] !== undefined ? String(r[c]).replace(/\|/g, '\\|') : '')).join(' | ')} |`);
  return [headerLine, sepLine, ...dataLines].join('\n') + '\n';
}

async function querySafe(sql, replacements = {}) {
  try {
    return await sequelize.query(sql, { replacements, type: QueryTypes.SELECT });
  } catch (err) {
    return [{ error: err.message }];
  }
}

async function main() {
  console.log('# Planning Engine Discovery Report\n');
  console.log(`_Generated on: ${new Date().toISOString()}_\n`);

  // 1. Annexure
  console.log('## 1. Annexure\n');

  console.log('### 1.1 Academic Years with row counts\n');
  const ayCounts = await querySafe(`
    SELECT academic_year, COUNT(*) as count 
    FROM app.annexure 
    GROUP BY academic_year 
    ORDER BY academic_year DESC
  `);
  console.log(toMarkdownTable(ayCounts));

  console.log('### 1.2 Distinct Batches with counts\n');
  const batchCounts = await querySafe(`
    SELECT batch, COUNT(*) as count 
    FROM app.annexure 
    GROUP BY batch 
    ORDER BY count DESC
  `);
  console.log(toMarkdownTable(batchCounts));

  console.log('### 1.3 Distinct Semesters with counts\n');
  const semCounts = await querySafe(`
    SELECT semester, COUNT(*) as count 
    FROM app.annexure 
    GROUP BY semester 
    ORDER BY count DESC
  `);
  console.log(toMarkdownTable(semCounts));

  console.log('### 1.4 Capacity Histogram (Top 25)\n');
  const capHist = await querySafe(`
    SELECT capacity, COUNT(*) as count 
    FROM app.annexure 
    GROUP BY capacity 
    ORDER BY count DESC 
    LIMIT 25
  `);
  console.log(toMarkdownTable(capHist));

  console.log('### 1.5 Count where capacity = 0 or NULL\n');
  const capZero = await querySafe(`
    SELECT 
      SUM(CASE WHEN capacity = 0 THEN 1 ELSE 0 END) as capacity_zero_count,
      SUM(CASE WHEN capacity IS NULL THEN 1 ELSE 0 END) as capacity_null_count,
      COUNT(*) as total_rows
    FROM app.annexure
  `);
  console.log(toMarkdownTable(capZero));

  console.log('### 1.6 Distinct Attribute, Category, Course Type\n');
  const distinctAttrs = await querySafe(`
    SELECT DISTINCT attribute FROM app.annexure ORDER BY attribute NULLS LAST
  `);
  console.log('**Attributes:**\n');
  console.log(toMarkdownTable(distinctAttrs));

  const distinctCats = await querySafe(`
    SELECT DISTINCT category FROM app.annexure ORDER BY category NULLS LAST
  `);
  console.log('**Categories:**\n');
  console.log(toMarkdownTable(distinctCats));

  const distinctCourseTypes = await querySafe(`
    SELECT DISTINCT course_type FROM app.annexure ORDER BY course_type NULLS LAST
  `);
  console.log('**Course Types:**\n');
  console.log(toMarkdownTable(distinctCourseTypes));

  console.log('### 1.7 Sample 20 Rows for batch ILIKE "UGLE2026%"\n');
  const ugleSample = await querySafe(`
    SELECT academic_year, batch, semester, course_code, course_title, credits, capacity, attribute, department, area 
    FROM app.annexure 
    WHERE batch ILIKE 'UGLE2026%' 
    LIMIT 20
  `);
  console.log(toMarkdownTable(ugleSample));

  // 2. StudentsMajorMinor
  console.log('## 2. StudentsMajorMinor\n');
  const smmStats = await querySafe(`
    SELECT 
      batch,
      COUNT(*) as total_students,
      SUM(CASE WHEN major IS NULL OR TRIM(major) = '' THEN 1 ELSE 0 END) as major_empty_count,
      SUM(CASE WHEN minor IS NULL OR TRIM(minor) = '' THEN 1 ELSE 0 END) as minor_empty_count,
      SUM(CASE WHEN secondary_major IS NOT NULL AND TRIM(secondary_major) != '' THEN 1 ELSE 0 END) as secondary_major_count
    FROM app.studentsmajorminor
    GROUP BY batch
    ORDER BY batch
  `);
  console.log(toMarkdownTable(smmStats));

  // 3. AnnexureStudentCourses
  console.log('## 3. AnnexureStudentCourses\n');
  const ascStats = await querySafe(`
    SELECT academic_year, COUNT(*) as count, COUNT(DISTINCT batch) as distinct_batches
    FROM app.annexurestudentcourses
    GROUP BY academic_year
    ORDER BY count DESC
  `);
  console.log(toMarkdownTable(ascStats));

  // 4. SectionCoding
  console.log('## 4. SectionCoding (All rows)\n');
  const scRows = await querySafe(`
    SELECT code, section_alphabet FROM app.section_coding ORDER BY id ASC
  `);
  console.log(toMarkdownTable(scRows));

  // 5. Faculty
  console.log('## 5. Faculty Statistics\n');
  const facActive = await querySafe(`
    SELECT active, COUNT(*) as count FROM app.faculty GROUP BY active ORDER BY count DESC
  `);
  console.log('**Active values:**\n');
  console.log(toMarkdownTable(facActive));

  const facRegVis = await querySafe(`
    SELECT regular_visiting, COUNT(*) as count FROM app.faculty GROUP BY regular_visiting ORDER BY count DESC
  `);
  console.log('**Regular / Visiting values:**\n');
  console.log(toMarkdownTable(facRegVis));

  const facDept = await querySafe(`
    SELECT department_id, COUNT(*) as faculty_count, SUM(CASE WHEN workload IS NOT NULL THEN 1 ELSE 0 END) as has_workload_count
    FROM app.faculty
    GROUP BY department_id
    ORDER BY department_id
  `);
  console.log('**Count by department_id:**\n');
  console.log(toMarkdownTable(facDept));

  // 6. Org and Contact counts
  console.log('## 6. HOD, School, Users Contact Counts (No personal data)\n');
  const hodCounts = await querySafe(`
    SELECT 
      active, 
      COUNT(*) as total, 
      SUM(CASE WHEN email IS NOT NULL AND TRIM(email) != '' THEN 1 ELSE 0 END) as has_email_count
    FROM app.hod
    GROUP BY active
  `);
  console.log('**HOD:**\n');
  console.log(toMarkdownTable(hodCounts));

  const schoolCounts = await querySafe(`
    SELECT 
      COUNT(*) as total_schools,
      SUM(CASE WHEN email_id IS NOT NULL AND TRIM(email_id) != '' THEN 1 ELSE 0 END) as has_email_count
    FROM app.school
  `);
  console.log('**School:**\n');
  console.log(toMarkdownTable(schoolCounts));

  const userCounts = await querySafe(`
    SELECT 
      COUNT(*) as total_users,
      SUM(CASE WHEN email IS NOT NULL AND TRIM(email) != '' THEN 1 ELSE 0 END) as has_email_count
    FROM app.users
  `);
  console.log('**Users:**\n');
  console.log(toMarkdownTable(userCounts));

  // 7. EndTermSemFacultyFeedback
  console.log('## 7. EndTermSemFacultyFeedback\n');
  const feedbackTerms = await querySafe(`
    SELECT term, COUNT(*) as count 
    FROM app.end_term_sem_faculty_feedback 
    GROUP BY term 
    ORDER BY count DESC 
    LIMIT 10
  `);
  console.log('**Top 10 Terms:**\n');
  console.log(toMarkdownTable(feedbackTerms));

  const feedbackOfferings = await querySafe(`
    SELECT DISTINCT course_offering 
    FROM app.end_term_sem_faculty_feedback 
    WHERE course_offering IS NOT NULL AND TRIM(course_offering) != ''
    LIMIT 15
  `);
  console.log('**15 Sample course_offering strings:**\n');
  console.log(toMarkdownTable(feedbackOfferings));

  const feedbackCounts = await querySafe(`
    SELECT 
      COUNT(*) as total_rows, 
      COUNT(DISTINCT primary_faculty_full_name) as distinct_primary_faculty
    FROM app.end_term_sem_faculty_feedback
  `);
  console.log('**Feedback Totals:**\n');
  console.log(toMarkdownTable(feedbackCounts));

  // 8. ClassroomMaster
  console.log('## 8. Classroom Master\n');
  const classTypes = await querySafe(`
    SELECT classroom_type, COUNT(*) as count 
    FROM app.classroom_master 
    GROUP BY classroom_type 
    ORDER BY count DESC
  `);
  console.log('**Classroom Types:**\n');
  console.log(toMarkdownTable(classTypes));

  const classCap = await querySafe(`
    SELECT capacity, COUNT(*) as count 
    FROM app.classroom_master 
    GROUP BY capacity 
    ORDER BY count DESC 
    LIMIT 15
  `);
  console.log('**Capacity sample (stored as TEXT):**\n');
  console.log(toMarkdownTable(classCap));

  // 9. FoundationCorePlanning
  console.log('## 9. Foundation Core Planning\n');
  const fcpCounts = await querySafe(`
    SELECT academic_year, batch, COUNT(*) as count 
    FROM app.foundation_core_planning 
    GROUP BY academic_year, batch 
    ORDER BY academic_year DESC, count DESC
  `);
  console.log(toMarkdownTable(fcpCounts));

  // 10. Department, School, Area (names and IDs only)
  console.log('## 10. Department, School, Area Catalog (Names and IDs only)\n');
  const depts = await querySafe(`SELECT id, description, school_id FROM app.department ORDER BY id ASC`);
  console.log('**Departments:**\n');
  console.log(toMarkdownTable(depts));

  const schools = await querySafe(`SELECT id, code, description FROM app.school ORDER BY id ASC`);
  console.log('**Schools:**\n');
  console.log(toMarkdownTable(schools));

  const areas = await querySafe(`SELECT id, name, department_id FROM app.area ORDER BY id ASC`);
  console.log('**Areas:**\n');
  console.log(toMarkdownTable(areas));

  await sequelize.close();
}

main().catch(async (err) => {
  console.error('Fatal error in discovery script:', err);
  try {
    await sequelize.close();
  } catch {}
  process.exit(1);
});
