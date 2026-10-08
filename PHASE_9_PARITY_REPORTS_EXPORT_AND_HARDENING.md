# PHASE 9 — Golden Parity, Reports, Excel Export, Timetable Readiness and Final Hardening

**Owner:** Team C / Engineer C  
**Dependency:** Phases 7–8  
**Primary goal:** prove the generated system can reproduce the reference planning workbook's important structural outputs, preserve reporting/export, and leave the system ready for the future timetable project.

> **Antigravity instruction:** This phase is not just “make reports look good.” It is the final proof that the architecture actually replaces manual Excel planning.

---

# 1. Files to create

```text
server/service/planning/reports/goldenParity.js
server/service/planning/reports/planningWorkbookView.js
server/service/planning/reports/timetableReadiness.js
server/scripts/planning/runGoldenParity.js
server/scripts/planning/runGenerationAcceptance.js

Code/src/components/planning/reports/GenerationParityCard.jsx
Code/src/components/planning/reports/TimetableReadinessCard.jsx
```

Tests:

```text
server/service/planning/reports/__tests__/goldenParity.test.js
server/service/planning/reports/__tests__/timetableReadiness.test.js
server/scripts/planning/__tests__/runGenerationAcceptance.test.js
```

---

# 2. Files to modify

```text
server/service/planning/reports/xlsxExporter.js
server/service/planning/reports/summaryQueries.js
server/service/planning/reports/uniqueCourses.js
server/service/planning/reports/sufficiency.js
server/service/planning/reports/facultyListReport.js
server/service/planning/reports/facultyLoadReport.js
server/service/planning/reports/parity.js
server/service/planning/reports/timetableFeed.js
server/controllers/planning/reportController.js
server/routes/planningReportRoutes.js
Code/src/pages/planning/ReportsExport.jsx
Code/src/components/planning/reports/SummaryTab.jsx
Code/src/components/planning/reports/UniqueCoursesTab.jsx
Code/src/components/planning/reports/SufficiencyTab.jsx
Code/src/components/planning/reports/FacultyListTab.jsx
Code/src/components/planning/reports/FacultyLoadTab.jsx
```

---

# 3. Golden parity philosophy

The workbook is a manually produced target example for AY 2027-28.

The test is not:

```text
Does the system reproduce every cell byte-for-byte?
```

The test is:

```text
Does the rule engine reproduce the structural planning result?
```

Compare at least:

```text
section rows
unique offerings
unique course codes
total credits
school totals
department totals
faculty sufficiency
section capacity distribution
section count distribution
```

Faculty assignments are intentionally excluded from generation parity because generation now starts with no faculty.

---

# 4. Golden fixture

Create:

```text
server/service/planning/reports/__fixtures__/golden_2027_28.json
```

Store:

```json
{
  "academic_year": "AY 2027-28",
  "section_rows": 1799,
  "unique_offerings": 1160,
  "unique_courses": 909,
  "total_credits": 4537,
  "school_summary": [...],
  "department_summary": [...],
  "faculty_sufficiency": {
    "required": 383,
    "strength": 204,
    "sufficiency": -186
  }
}
```

Add capacity distribution and section-count-per-offering distribution.

Do not store personal faculty names from the workbook in the golden fixture.

---

# 5. `goldenParity.js`

Implement:

```js
async function compareCycleToGolden(cycleId, fixture)
function compareScalar(actual, expected, field)
function compareRows(actual, expected, keys)
function compareDistribution(actual, expected)
function buildParitySummary(result)
```

Return:

```json
{
  "passed": true,
  "checks": [
    { "name": "section_rows", "passed": true, "actual": 1799, "expected": 1799 },
    ...
  ],
  "differences": []
}
```

A parity difference must identify the dimension.

Example:

```text
Department Economics credits expected 371, actual 365
```

Do not simply return `false`.

---

# 6. Capacity distribution parity

The reference has many capacities beyond 40.

The parity report must compare the distribution instead of assuming 40 everywhere.

Examples from the reference include:

```text
40
30
25
60
20
50
75
150
```

The final test should allow a known/approved delta only if it is explicitly documented and caused by a source-data difference.

Never silently widen the tolerance to make the test pass.

---

# 7. Section-count parity

Compare how many sections each offering received:

```text
1 section
2 sections
3 sections
...
```

This is more meaningful than only comparing total rows because a bad generator could produce the right number of rows while distributing them across courses incorrectly.

---

# 8. Department parity

Compare at least:

```text
section rows
credits
unique course codes
```

Department names should be normalized using existing department master data before comparison.

Do not compare string formatting differences in department names as planning failures.

---

# 9. Faculty sufficiency parity

Use the exact formula implemented in Phase 4:

```text
ceil(department_credits / workload_credits_per_faculty)
```

The golden workbook currently uses 12 credits.

Assert:

```text
required = 383
strength = 204
sufficiency = -186
```

The current faculty strength must come from the live database, so the acceptance environment must either contain the same fixture faculty counts or the test must inject a known faculty fixture.

Do not hard-code live production strength into application code.

---

# 10. Acceptance script

Create:

```text
server/scripts/planning/runGenerationAcceptance.js
```

Usage:

```bash
node server/scripts/planning/runGenerationAcceptance.js --cycle 123 --golden 2027-28
```

It should:

1. verify cycle exists
2. verify generation status
3. read summary
4. run golden parity
5. run structural validation
6. run timetable readiness
7. print PASS/FAIL table

Example:

```text
Academic Planning Acceptance — AY 2027-28

Generation             PASS
Sections               PASS 1799 / 1799
Offerings              PASS 1160 / 1160
Unique courses         PASS 909 / 909
Credits                PASS 4537 / 4537
School summary         PASS
Department summary     PASS
Faculty sufficiency    PASS
Section distribution   PASS
Timetable readiness    PASS

OVERALL: PASS
```

Exit code must be `0` on pass and `1` on failure.

---

# 11. Excel exporter

The existing `server/service/planning/reports/xlsxExporter.js` is valuable and should be preserved.

Update it so it consumes the new canonical plan summary/report services instead of duplicating SQL formulas.

The exported Sheet 1 must continue to produce these columns in this order:

```text
Academic Year
Batch
Semester
Course Code
Course Title
Credits
Section ID
Capacity
Major
Minor
Area
Department
School
PF Regular/Visiting
Primary Faculty Name
Primary Faculty Credits
Secondary Faculty Name
SF Regular/Visiting
Secondary Faculty Credits
Remark
```

The export may remain asynchronous because file creation can be slower and is not the planning-generation operation.

This is where queue usage is acceptable.

---

# 12. Export versus generation boundary

Explicitly document in code:

```text
Generation = direct synchronous operation
Export = asynchronous file operation allowed
Notifications = asynchronous operation allowed
```

Do not let a future developer move generation back onto `EXPORT_XLSX` or another queue simply because the export worker already exists.

---

# 13. Unique Course sheet

`xlsxExporter.js` should keep the `Unique Course` output but source its rows from `getUniqueCourseSummary()` where possible.

Do not create a second definition of “unique course”.

---

# 14. Summary sheets

Preserve the reference workbook structure:

```text
Summary
Unique Course Summary
Faculty Sufficiency
Faculty List
```

Use the new canonical reporting services.

Do not reconstruct the Summary sheet by re-reading the XLSX reference.

---

# 15. Timetable readiness

The user explicitly said `ClassroomMaster` belongs to the later timetable project. This phase should prepare, not implement the timetable.

Create:

```text
server/service/planning/reports/timetableReadiness.js
```

Implement:

```js
async function getTimetableReadiness(cycleId)
```

Return checks such as:

```text
course/section identity present
section capacity present
sessions present
faculty assigned where required
room assignment = NOT YET REQUIRED
merged sections valid
cancelled sections excluded
```

Future timetable code can consume `timetableFeed.js` from this clean contract.

Do not assign classrooms here.

---

# 16. Timetable feed

Update `timetableFeed.js` so it produces one normalized row per active section:

```text
cycle_id
batch
semester
course_code
section_id
credits
sessions
capacity
enrolled
primary_faculty_id
secondary_faculty_id
```

Include no room/classroom fields yet unless null placeholders are required by the current interface.

---

# 17. Reports UI

`ReportsExport.jsx` should present:

```text
Summary
Unique Courses
Faculty Sufficiency
Faculty List
Faculty Load
Timetable Readiness
Export
```

Do not show Excel parity as a normal production report unless admin/debug mode is enabled.

---

# 18. Summary UI

The Summary tab should read directly from the new summary endpoint.

Top cards:

```text
Sections
Offerings
Courses
Credits
```

Then:

```text
By School
By Department
```

The page should be useful even before faculty assignment.

---

# 19. Faculty sufficiency UI

Show:

```text
Department
Credits
Required Faculty
Current Faculty
Sufficiency
```

Negative values should be visibly represented as shortages, but do not hard-code colors in the underlying logic; use the project design system.

---

# 20. Golden parity UI

`GenerationParityCard.jsx` is admin/debug only.

It should show:

```text
Reference parity
✓ Sections
✓ Offerings
✓ Courses
✓ Credits
✓ Department totals
✓ Faculty sufficiency

7 / 7 checks passed
```

If mismatched:

```text
3 checks failed

Department Economics: 365 vs 371 credits
```

---

# 21. Final queue audit

Before accepting the redesign, search:

```bash
grep -RniE "addPlanningJob.*(PIPELINE_RUN|DEMAND_RUN|COPYFWD_RUN|SECTIONING_APPLY)|PIPELINE_RUN|DEMAND_RUN|COPYFWD_RUN|SECTIONING_APPLY" server Code/src
```

Any remaining generation use is a blocker.

Allowed queue users:

```text
EXPORT_XLSX
NOTIFY
FEEDBACK_INDEX_REFRESH
```

Only when genuinely asynchronous.

---

# 22. Final Rust audit

```bash
grep -RniE "plan_cycle|plan_offering|plan_section|postgres|sqlx" rust-planning-service/src
```

The section engine must not depend on the planning database.

---

# 23. Final frontend contract audit

Search:

```bash
grep -RniE "job\.status|job\.state|job:progress|job:done|job:error|PipelineRunPanel|Run Pipeline" Code/src
```

Old job/pipeline generation calls should not remain in the active generation UI.

---

# 24. End-to-end acceptance test

Perform this exact scenario in a development environment.

### Step A — Create cycle

Create AY 2027-28 with:

```text
default capacity = 40
min tail ratio = 75%
strategy = Fill Then Rebalance
```

### Step B — Generate

Click one button:

```text
Generate Plan
```

Verify:

```text
no queue job created
no manual pipeline step required
loading modal shown
successful result returned
```

### Step C — Inspect

Open grid.

Search:

```text
ACCT201
```

Verify sections and capacities exist.

### Step D — Edit

Batch change a selected group.

Verify preview and audit.

### Step E — Faculty

Assign Primary Faculty.

Verify feedback and load.

### Step F — Review

Open Dean Review.

Verify counts.

### Step G — Export

Export Excel.

Verify Sheet 1 and summary sheets.

### Step H — Timetable

Verify timetable readiness endpoint returns valid normalized rows.

---

# 25. Performance hardening

Measure:

```text
Generation total duration
Rust calculation duration
DB write duration
Grid first-page query duration
Bulk-edit duration
Summary duration
```

Log durations with the existing server logger but do not expose sensitive data.

At minimum the generation log should contain:

```text
cycle_id
request_id
total_ms
input_ms
rust_ms
persist_ms
section_count
offering_count
```

Do not log student names/emails or faculty names in generation timing logs.

---

# 26. Error-path hardening

Test:

```text
Annexure missing
Demand missing
Prior cycle missing
Rust unavailable
Rust malformed output
DB write failure
locked cycle
concurrent generation
bulk-edit conflict
faculty deleted/inactive
```

For every failure, verify the user receives a meaningful message and the database remains consistent.

---

# 27. Migration validation

Run every planning migration in a fresh DB and in an existing DB.

Verify:

```text
001
002
003
004
005
006
007
```

No migration may depend on manually pre-created columns from another migration.

Specifically validate any old schema/model mismatch around `plan_course_policy` fields. The new Rust service must not query fields that do not belong to its contract.

---

# 28. Final build/test commands

Backend:

```bash
cd server
npm run lint
npm test
```

Frontend:

```bash
cd Code
npm run lint
npm run build
npm test
```

Rust:

```bash
cd rust-planning-service
cargo fmt --check
cargo test
cargo build
```

Acceptance:

```bash
node server/scripts/planning/runGenerationAcceptance.js --cycle <ID> --golden 2027-28
```

---

# 29. Final grep gates

### No generation queue

```bash
grep -RniE "PIPELINE_RUN|DEMAND_RUN|COPYFWD_RUN|SECTIONING_APPLY" server Code/src
```

Expected: no active runtime generation references.

### No Planning Home

```bash
grep -RniE "Planning Home|PlanningHome|/planning/home" Code/src
```

Expected: only deliberate backward-compatibility redirect if one remains.

### No Excel import for runtime generation

```bash
grep -RniE "XLSX_IMPORT|import.*xlsx|read.*xlsx" server/service/planning/generation server/controllers/planning
```

Expected: no runtime generation import path.

### No Rust DB authority

```bash
grep -RniE "plan_cycle|plan_offering|plan_section|DATABASE_URL|sqlx" rust-planning-service/src
```

Expected: none in the pure sectioning implementation.

---

# 30. Product acceptance criteria

The redesign is successful when a new planner can do this without documentation:

```text
Open Academic Planning
↓
Select AY
↓
Click Generate Plan
↓
Wait through clear progress messages
↓
See completed plan
↓
Search/filter grid
↓
Change one value
↓
Select many rows
↓
Apply a rule with preview
↓
Assign faculty with feedback visible
↓
Open Summary
↓
Export Excel
```

They should not need to know:

```text
what AnnexureStudentCourses is
what a queue worker is
what Rust does
how cohort year is calculated
how section tails are rebalanced
how ownership is resolved
what regex creates a section ID
```

Those are engineering responsibilities, not planner responsibilities.

---

# 31. Final definition of done

- [ ] Golden structural parity is tested.
- [ ] Summary is live and consistent with the plan.
- [ ] Export reproduces the expected workbook structure.
- [ ] Faculty reports use current plan state.
- [ ] Timetable feed is ready for the next project.
- [ ] Direct generation has no planning queue.
- [ ] Post-generation editing is flexible and audited.
- [ ] Faculty assignment is separate from generation.
- [ ] Rust is stateless.
- [ ] All backend/frontend/Rust tests pass.
- [ ] Acceptance script exits 0 for the reference fixture.
