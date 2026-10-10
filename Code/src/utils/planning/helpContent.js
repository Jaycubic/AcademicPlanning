// src/utils/planning/helpContent.js
'use strict';

export const CYCLE_EXPLAINER_TEXT = {
  p1: 'A planning cycle is one complete academic-year plan. Think of it as a folder for "AY 2027-28": it holds that year\'s settings (like class size), every course the university will run, the sections of each course, the faculty assigned, and the approvals from HODs and Deans.',
  p2: 'Why a separate cycle per year? So last year\'s finished plan stays untouched while you build this year\'s, and the two can be compared.',
  p3: 'The dropdown at the top ("Planning year") simply chooses which year\'s plan you are looking at. Everything on the page — numbers, tables, buttons — belongs to that year.',
  p4: 'A cycle moves through six stages: Draft → Demand ready → Sectioned → Faculty entry → Under review → Locked. The stage is shown next to the year and tells you what everyone can do right now.',
  p5: '"Excel copy" years are frozen imports of the old manual workbook. They are read-only and exist so you can check that the system produces the same numbers.',
};

export const TOOLTIPS = {
  planning_year:
    'Each planning year is one "cycle" — a complete plan for one academic year (e.g. AY 2027-28), with its own settings, classes, faculty and approvals.',
  cycle:
    'Each planning year is one "cycle" — a complete plan for one academic year (e.g. AY 2027-28), with its own settings, classes, faculty and approvals.',
  baseline: 'A frozen copy imported from the Excel plan, used only for comparison.',
  excel_copy: 'A frozen copy imported from the Excel plan, used only for comparison.',
  locked_section: 'The engine never changes a locked section.',
  capacity_source:
    'Where the section capacity came from (e.g. course-specific policy or default).',
  demand: 'Students who need this course based on degree curricula and Major/Minor choices.',
  pf_sf:
    'Primary / Secondary faculty — their credits must add up to the course credits.',
  tbd: 'To be decided — faculty not yet chosen.',
  workload: '12 credits ≈ one full-time teaching load.',
  sufficiency: 'Faculty available − faculty required.',
};

export const EMPTY_STATES = {
  no_cycles: (nextYear = 'AY 2027-28') =>
    `No planning year yet. Start Academic Planning to create ${nextYear}.`,
  hod_no_sections:
    'Nothing to plan for your department yet. The administrator is still preparing the plan.',
  hod_outside_faculty_entry:
    'Faculty entry has not opened yet. You will receive an e-mail when it does.',
  non_planner:
    'You are not set up as an HOD or Dean. Ask an administrator to link your e-mail.',
};

export const HELP_SECTIONS = [
  {
    id: 'cycle',
    title: 'What is a planning cycle?',
    routeMatch: ['/planning/console'],
    content: `
### What is a planning cycle?
**A planning cycle is one complete academic-year plan.** Think of it as a folder for "AY 2027-28": it holds that year's settings (like class size), every course the university will run, the sections of each course, the faculty assigned, and the approvals from HODs and Deans.

**Why a separate cycle per year?** So last year's finished plan stays untouched while you build this year's, and the two can be compared.

**The dropdown at the top ("Planning year")** simply chooses which year's plan you are looking at. Everything on the page — numbers, tables, buttons — belongs to that year.

**A cycle moves through six stages:** Draft → Demand ready → Sectioned → Faculty entry → Under review → Locked. The stage is shown next to the year and tells you what everyone can do right now.

**"Excel copy" years** are frozen imports of the old manual workbook. They are read-only and exist so you can check that the system produces the same numbers.
`,
  },
  {
    id: 'journey',
    title: 'The journey in 12 steps',
    routeMatch: ['/planning/console'],
    content: `
### The 12-Step Planning Journey
1. **Course Allocation (LEDGER):** Students are allocated to course codes according to criteria rules.
2. **Settings (SETUP):** Check class size (40), tail ratio, and workload (12 credits).
3. **Preflight (PREFLIGHT):** Preflight validates student Major/Minor declarations and prerequisites.
4. **Demand Calculation (DEMAND):** Counts required seats per course, batch, and semester.
5. **Copy-Forward (COPY_FORWARD):** Brings over first-year, postgraduate, and Foundation Core classes.
6. **Sectioning Engine (SECTIONING):** Generates sections (A, B, C...) based on class size capacity.
7. **Data Quality (DATA_QUALITY):** Verifies course owners, departments, and validation checks (V001–V012).
8. **Open Faculty Entry (OPEN_FACULTY_ENTRY):** Admin opens the cycle for departmental assignment.
9. **Faculty Assignment (FACULTY_ENTRY):** HODs assign Primary and Secondary faculty to each section.
10. **Dean Review (REVIEW):** Deans inspect department workloads and approve plans.
11. **Lock Plan (LOCK):** Freezes the cycle so no further edits occur.
12. **Export & Timetable (EXPORT):** Generates parity reports, 6-tab Excel workbooks, and timetable feeds.
`,
  },
  {
    id: 'roles',
    title: 'Who does what',
    routeMatch: ['/planning/console'],
    content: `
### Roles & Responsibilities
- **Administrator:** Creates cycles, configures policies, calculates demand, runs sectioning, and locks final plans.
- **Head of Department (HOD):** Assigns faculty (regular, visiting, or TBD) to sections belonging to their department and submits for Dean review.
- **Dean:** Inspects sufficiency, faculty balance across departments in the school, and approves or returns submissions.
`,
  },
  {
    id: 'console',
    title: 'Planning Console',
    routeMatch: ['/planning/console'],
    content: `
### Planning Console
The central operations deck for Administrators.
- **Pipeline:** Run preflight checks, calculate demand, copy-forward, and run validations.
- **Course Owners:** Ensure each course has a designated Department and School.
- **Capacity Policies:** Override default capacity (40) for specific courses or seminar classes.
- **Settings:** Adjust workload credits per faculty (12), minimum tail ratio, and rules.
`,
  },
  {
    id: 'grid',
    title: 'The Planning Grid',
    routeMatch: ['/planning/grid'],
    content: `
### The Planning Grid
A dense spreadsheet view of all active course offerings and sections in the selected planning year.
- Filter by School, Department, Batch, Semester, or search course code.
- Add sections, rebalance capacities, lock individual sections, and preview section ID codes.
`,
  },
  {
    id: 'workspace',
    title: 'Faculty Assignment',
    routeMatch: ['/planning/workspace'],
    content: `
### Faculty Assignment (HOD Workspace)
The department-specific tool for assigning instructors to sections.
- **Primary Faculty:** Must be assigned with credits matching course requirements.
- **Secondary Faculty:** Optional co-instructor sharing credits.
- **Visiting / TBD:** Flag sections where recruitment is ongoing.
- **Submission:** When all sections are filled or marked TBD, submit the plan to your Dean.
`,
  },
  {
    id: 'review',
    title: 'Dean Review',
    routeMatch: ['/planning/review'],
    content: `
### Dean Review
The review desk for School Deans.
- Review submitted department plans.
- Inspect faculty sufficiency, total credits, and unassigned sections.
- Approve plans to lock them in, or Return with feedback notes for the HOD.
`,
  },
  {
    id: 'reports',
    title: 'Reports & Export',
    routeMatch: ['/planning/reports'],
    content: `
### Reports & Export
- **Summary:** Sections and credits aggregated by School and Department.
- **Unique Courses:** First occurrence of each course code.
- **Faculty Sufficiency:** Required vs Current Strength per department.
- **Faculty Load:** Individual planned teaching credits vs 12-credit workload.
- **Excel Export:** 6-tab workbook replicating the official planning spreadsheet.
`,
  },
  {
    id: 'section_ids',
    title: 'Section IDs and capacity',
    routeMatch: ['/planning/grid', '/planning/console'],
    content: `
### Section IDs and Capacity
- Section IDs follow university conventions based on batch, department, and section letter (e.g. \`UGLE2026-FIN-A\`).
- Capacity defaults to 40 seats. The tail rule balances excess students (e.g. 50 students → sections of 25 and 25).
`,
  },
  {
    id: 'glossary',
    title: 'Glossary',
    routeMatch: [],
    content: `
### Key Terms
- **Cycle:** One complete academic year plan (e.g., AY 2027-28).
- **Offering:** A course scheduled for a specific batch and semester.
- **Section:** A single classroom cohort of an offering.
- **Workload:** Expected teaching credits per full-time faculty member (default 12).
- **Sufficiency:** Available faculty count minus required faculty count.
`,
  },
  {
    id: 'faq',
    title: 'FAQ',
    routeMatch: [],
    content: `
### Frequently Asked Questions
**Q: Can I edit an Excel Copy cycle?**
A: No, baseline cycles are frozen golden records for parity comparison.

**Q: What happens if student course allocations change?**
A: The system marks Demand as "Stale" on Planning Home and prompts you to recalculate.

**Q: How do I change faculty workload?**
A: In Planning Console → Settings, update "Workload credits per faculty".
`,
  },
];
