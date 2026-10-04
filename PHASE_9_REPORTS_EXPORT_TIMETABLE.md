# PHASE 9 — Summaries, Faculty Sufficiency, Excel Export, Parity, Timetable Feed

Two halves, two owners, **one contract** (Part A is frozen first so Part B can mock it):
- **Part A — API** → **Member A** (free after P1–P3). Needs P1, P2 (baseline import), P4 (grid rows), P5 (`attachScope`/gate), P6 (`facultyLoad.js`).
- **Part B — UI** → **Member C**. Needs P7 kit; P8 optional (shares `FeedbackChip`, import it if merged, otherwise skip that column).

**Read first (both):** `00_OVERVIEW.md` §3 (what the Excel encodes), **§9 (golden numbers)**, §13 (Q1, Q7, Q8); `00_UI_OVERVIEW.md` §4–§6. The original workbook `Academic_Planning_AY_2027-28.xlsx` stays open on the desk for both parts.

---

# PART A — API (Member A)

> **Antigravity prompt header:** *Implement reporting as read-only SQL + an exceljs exporter. All metrics are computed over ACTIVE sections of ACTIVE offerings. Re-use `permissionGate` (`REPORT_READ`) and `scopeWhere`. Keep every query parameterised. The export must reproduce the original workbook's 6 tabs and column order.*

## A1. Owns
```
server/service/planning/reports/summaryQueries.js     (school / department / unique-course aggregates)
server/service/planning/reports/uniqueCourses.js
server/service/planning/reports/sufficiency.js
server/service/planning/reports/facultyListReport.js
server/service/planning/reports/facultyLoadReport.js  (reuses ../facultyLoad.js plannedLoad)
server/service/planning/reports/parity.js
server/service/planning/reports/goldenBaseline.json
server/service/planning/reports/timetableFeed.js
server/service/planning/reports/xlsxExporter.js
server/service/planning/reports/exportStore.js
server/workers/planning/exportHandler.js              (registers EXPORT_XLSX)
server/controllers/planning/reportController.js
server/routes/planningReportRoutes.js                 (fill P1 stub; first line router.use(attachScope))
server/service/planning/reports/__tests__/*.test.js
```
Common to every endpoint: `validateToken`, `attachScope`, `permissionGate.assert(req,{action:'REPORT_READ',cycle})`; non-admins are **always** restricted with `scopeWhere` (their departments only). Envelope responses.

## A2. Metric definitions (shared by all endpoints — implement once in `summaryQueries.js`)
- **Section-row set:** `plan_section s JOIN plan_offering o` where `o.cycle_id=:c AND o.status='ACTIVE' AND s.status='ACTIVE'`.
- `sections` = `COUNT(s.id)`; `credits` = `SUM(o.credits)` **per section row** (a course with 8 sections contributes 8× — identical to Excel `COUNTA`/`SUM` over tab 1).
- Group labels use the **offering snapshot text** `o.school` / `o.department` (what the Excel shows), not the FK tables, so baseline parity holds even if FK resolution is incomplete.
- `workload` = `cycle.workload_credits_per_faculty` (12).

## A3. Endpoints

### `GET /cycles/:id/summary/school`
`{data:{rows:[{school, sections, credits}], total:{sections, credits}}}` ordered by school name. (Golden for baseline: Business 464/1157 · Communication 264/644 · CDS 105/315 · Design,Art&Perf 209/523 · Liberal Ed 757/1898 · total 1799/4537.)

### `GET /cycles/:id/summary/department`
`rows:[{department, school, sections, credits}]` + `total`. Ordered by department.

### `GET /cycles/:id/summary/unique-courses?detail=false&page&limit&q`
**Rule (verified against the Excel):** the *Unique Course* tab is the **first occurrence of each Course Code**. Define the first occurrence as the offering with the lowest `o.id` among offerings of that code that have ≥ 1 active section (the baseline import inserts offerings in sheet order, so id order = sheet order).
```sql
WITH first_off AS (
  SELECT DISTINCT ON (o.course_code) o.*
  FROM app.plan_offering o
  WHERE o.cycle_id=:c AND o.status='ACTIVE'
    AND EXISTS (SELECT 1 FROM app.plan_section s WHERE s.offering_id=o.id AND s.status='ACTIVE')
    /* scope */
  ORDER BY o.course_code, o.id)
SELECT department, COUNT(*) AS courses, SUM(credits) AS credits FROM first_off GROUP BY department ORDER BY department;
```
`detail=false` → `{rows:[{department, courses, credits}], total}`; `detail=true` → paginated list `{course_code, course_title, credits, department, school, area, first_batch, first_semester, first_section_id, sections_total_across_cycle, batches_count}` (`q` ILIKE on code/title). Document in the response `meta.rule` the sentence "First occurrence of each course code". Edge: a code with differing credits across offerings uses the first one (the workbook has exactly one such code).

### `GET /cycles/:id/summary/faculty-sufficiency?include_empty=false`
Per department (offering snapshot text; FK id used to count faculty):
```
credits   = Σ section-row credits for that department
required  = CEIL(credits / workload)                          -- per department
strength  = COUNT(faculty WHERE department_id = dept.id AND isActiveToken(active))   -- cycle.config.strength_filter
strength_all     = COUNT(faculty in dept)                      -- ignores active flag
regular_strength = COUNT(... AND lower(regular_visiting) LIKE 'regular%')
sufficiency = strength − required                              -- Q1 (config.sufficiency_rule)
```
Response `{rows:[{department, school, credits, required, strength, strength_all, regular_strength, sufficiency}], total:{credits, required (SUM of per-department values, NOT ceil of total), strength, sufficiency}, meta:{workload, rule:'STRENGTH_MINUS_REQUIRED'}}`. Golden: total required **383**, strength **204** (when `strength_all` is used — see A8 note), 13 departments. `include_empty=true` adds departments with faculty but no sections.
> ⚠ The original sheet's *Faculty Sufficiency* column E is **hard-coded** and does not equal strength − required (e.g. CDS: 15 − 27 = −12, sheet says −9). Do not try to reproduce those numbers; the API computes the formula consistently. Flag this to the client in the UI help text (Part B).

### `GET /cycles/:id/summary/faculty-list?page&limit&q&department_id`
From `app.faculty` joined to `department/school/area`, `isActiveToken(active)` unless `include_inactive=true`: `{sr_no, employee_id, name, designation, designation_with_area (designation || ' - ' || area), school, school_code, reporting_manager, department, area, regular_visiting, workload, active}`; ordered by `name`. **Not available in the `faculty` model: DOJ and Secondary Designation** (Excel columns D and G) → returned as `null`; `meta.gaps:['doj','secondary_designation']`. **Open question Q9 for the client:** where does DOJ live?

### `GET /cycles/:id/summary/faculty-load?department_id=&over_only=false&page&limit&q`
Per linked faculty with ≥ 1 assignment in the cycle: `{faculty_id, name, department, employment_type, workload, planned, planned_in_department (only when department_id given), delta (planned − workload), over, sections:n}` ; `department_id` filters to faculty who teach **in sections of that department** but `planned` is their **total across the whole cycle** (so cross-department overload is visible). `meta.unassigned:{tbd_sections, tbd_credits, missing_sections, missing_credits, unlinked_names}` (same scope). Uses `facultyLoad.plannedLoad`. Gate `REPORT_READ`.

### `POST /cycles/:id/export`  (job) · `GET /exports/:fileId` (download)
Body `{scope:'FULL'|'DEPARTMENT', department_ids?:[…], tabs?:[…]}`. Non-admins are forced to `DEPARTMENT` with their own departments (and only the `planning` + `summary` tabs). Returns `202 {data:{jobId}}`; the job result is `{file_id, filename, size_bytes, expires_at}`. `exportStore.js`: files in `server/tmp/planning-exports/<uuid>.xlsx` + `<uuid>.json` metadata `{cycle_id, user_id, filename, created_at}`; on every job start delete files older than 24 h. `GET /exports/:fileId`: `validateToken`; allowed for creator or admin; `Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`, `Content-Disposition: attachment; filename="Academic_Planning_<AY>.xlsx"`; 404 `EXPORT_EXPIRED`.

#### Workbook specification (`xlsxExporter.js`, exceljs)
| # | Sheet name | Content |
|---|---|---|
| 1 | `Academic Planning ${academic_year}` (e.g. `Academic Planning AY 2027-28`) | Row 1 headers **exactly**: `Academic Year, Batch, Semester, Course Code, Course Title, Credits, Section ID, Capacity, Major, Minor, Area, Department, School, PF Regular/Visiting, Primary Faculty Name, Primary Faculty Credits, Secondary Faculty Name, SF Regular/Visiting, Secondary Faculty Credits, Remark` (A–T). One row per active section. Order: `course_code, batch, semester_no NULLS LAST, seq`. Values: Major/Minor = `COALESCE(section.attr, offering.attr)` (`-` when none); PF name `TBD` for `is_tbd`, blank when none; credits numeric (no trailing `.0`); blank Section ID/Capacity when NULL. |
| 2 | `Unique Course ${yy-yy}` (e.g. `Unique Course 27-28`) | Same 20 columns + `U Total Credits` (`=P2+S2`) and `V` (`=U2=F2`, header a single space like the original). One row per unique course = **first active section of the first-occurrence offering** (A2 rule). |
| 3 | `Summary` | Two static tables: School (A2:C…) and Department (G2:I…), headers `School / Department`, `COUNTA of Course Code`, `SUM of Credits`, then `Grand Total` row. |
| 4 | `Unique Course Summary` | A2:C… `Department`, `COUNTA of Course Code`, `SUM of Credits` + `Grand Total`. |
| 5 | `Faculty Sufficiency` | A1 title `Faculty Sufficiency Year wise-Department wise`; row 2 `Department | AY 27-28`; row 3 headers `Total Credits\n AY 27-28 | Total Faculty required | Current Faculty Strength | Faculty Sufficiency`; data rows from row 4 with **live formulas** (as in the original): `B=SUMIFS('<sheet1>'!F:F,'<sheet1>'!L:L,A4)`, `C=ROUNDUP(B4/<workload>,0)`, `D=COUNTIFS('Faculty List'!J:J,A4)`, `E=D4-C4`; `Grand Total` row with `SUM`s. Write cached `result` values too so previewers show numbers. |
| 6 | `Faculty List` | Headers `Sr No., Emp Code, Name, DOJ, Designation, Designation with Area, Secondary Designation, Faculty of, Reporting Manager, Department of, Area`; `Faculty of` = `<school description> (<code>)`; DOJ/Secondary Designation blank (gap Q9). Contains **active** faculty only so `COUNTIFS('Faculty List'!J:J, dept)` equals the API `strength`. |
Styling: header row bold, fill `#1E3C72` with white text on sheets 1–2 and 6, freeze row 1, autofilter on sheets 1, 2, 6, sensible column widths (Title 40, Names 28, others 14), number format `0` for credits/capacity. `DEPARTMENT` scope → only sheet 1 (+ sheet 3 for those departments).
Use `Workbook` (in-memory; ≈ 1,800 rows is small). Job progress at each sheet (`job.updateProgress`).

### `GET /cycles/:id/parity?against=<cycleId>&category=&page&limit`
1. **`golden`** (only when `cycle.is_baseline`): list of `{key, label, expected, actual, pass}` for every number in OVERVIEW §9 (`goldenBaseline.json` holds the expectations; create it from that table). Includes: sections 1799; credits 4537; unique courses 909; unique credits 2420; rows/credits per school (5) and per department (13); unique per department (13); required faculty total 383; strength total 204; distinct PF names 318; rows without section id 107.
2. **`diff`** (requires `against`; admin only): key `(batch, semester_canon, course_code)` where `semester_canon = normalizeSemester(semester).label` (so `Term-4` ≡ `Term 4`). Per key compute `{sections, capacity_total, credits_sum}` for both cycles; categories: `ONLY_IN_CYCLE`, `ONLY_IN_BASELINE`, `SECTION_COUNT_DIFF`, `CAPACITY_DIFF`, `SAME`. Response `{summary:{only_in_cycle,only_in_baseline,section_count_diff,capacity_diff,same}, rows (paginated, filterable by category) , meta}` each row: `{batch, semester, course_code, course_title, base:{sections,capacity}, cur:{sections,capacity}, category}`. Optional `batch_year_shift` (int, default 0) applies `shiftBatchYears` (P2) to the **cycle's** batches before comparing.

### `GET /cycles/:id/timetable-feed?format=json|csv&department_id=`  (Q8)
Flat list for the future Timetable project; status must be ≥ SECTIONED. Row:
`{section_pk, section_id, batch, semester, semester_no, course_code, course_title, credits, sessions, capacity, enrolled, is_merged, department, school, area, pf:{faculty_id,name,employment_type}|null, sf:{…}|null, remark, needs_large_room}`.
`meta`: `{sections, missing_sessions, rooms:{count, max_capacity, by_type:{<classroom_type>:n}}, sections_over_max_room:n, tbd_primary:n}`. Rooms from `classroom_master` — **`capacity` is TEXT**: parse with `NULLIF(regexp_replace(capacity,'[^0-9]','','g'),'')::int`, ignore unparsable. `needs_large_room = capacity > rooms.max_capacity`. CSV uses the same column order (flatten `pf_*`, `sf_*`).

### `GET /cycles/:id/audit?entity=&q=&page&limit` (admin)
Paginated `plan_audit_log` for the cycle: `{id, created_at, entity, entity_id, action, username, summary}` where `summary = Object.keys(diff(before,after)).slice(0,5).join(', ')`; full `before/after` on `GET /cycles/:id/audit/:logId`.

## A4. Tests
- **Golden:** import the real workbook (P2 importer) in a test DB and assert every `golden` check passes (**this is the acceptance test for the whole project**). If it is not feasible in CI, run it as `node server/scripts/planning/verifyGolden.js <xlsx>` and attach the output to the PR.
- Unit: `sufficiency` (per-dept ceil, total = sum of ceils, sufficiency sign), unique-course first-occurrence (fixture where code appears in 3 offerings with different batches; lowest id wins), `semester_canon` equivalence in parity, classroom capacity parsing (`'40'`, `'40 seats'`, `''`, `null`).
- Export: generate from a small cycle, re-open with exceljs: sheet names, header cells A1:T1, formulas present in `Faculty Sufficiency!B4/C4/D4/E4`, `Unique Course` U/V formulas.
- Permissions: HOD export contains only own departments; other user's `fileId` → 403/404.

## A5. Acceptance (Part A)
- [ ] `verifyGolden` passes on the baseline cycle (all keys).
- [ ] Exported workbook opens in Excel without repair prompts; tab names/orders/column headers identical to the original; formulas recalc to the same totals.
- [ ] Non-admin responses contain only in-scope departments in **every** endpoint.
- [ ] Endpoints respond < 1.5 s on the 1,799-row baseline.
- [ ] Contract frozen: post the response JSON samples to the team channel (C builds `__fixtures__` from them).

---

# PART B — UI (Member C)

> **Antigravity prompt header:** *Implement the Reports & Export page. Charts use `recharts` (already a dependency); everything else uses the P7 kit. Downloads must go through axios (auth header + device id) → blob → `file-saver`. Do not edit any P7/P8 file.*

## B1. Owns
```
src/pages/planning/ReportsExport.jsx                       (replace P7 placeholder body)
src/services/planning/reportService.js
src/components/planning/reports/
   ReportsTabs.jsx  SummaryTab.jsx  UniqueCoursesTab.jsx  SufficiencyTab.jsx  FacultyLoadTab.jsx  FacultyListTab.jsx
   ParityTab.jsx  TimetableReadinessTab.jsx  ActivityTab.jsx  ExportDialog.jsx  GoldenChecks.jsx  SufficiencyChart.jsx  DeptBarChart.jsx
src/hooks/planning/useExport.js
src/utils/planning/{downloadBlob.js,reportFormat.js}
src/**/__tests__/*
src/services/planning/__fixtures__/{summary_school.json,summary_department.json,unique_summary.json,unique_detail.json,sufficiency.json,faculty_load.json,faculty_list.json,parity_golden.json,parity_diff.json,timetable_feed.json,audit.json,export_job.json}
```

## B2. Service & hooks
`reportService`: `summarySchool(id)`, `summaryDepartment(id)`, `uniqueCourses(id,{detail,page,limit,q})`, `sufficiency(id,{include_empty})`, `facultyList(id,params)`, `facultyLoad(id,params)`, `startExport(id,body)` (202 → `{jobId}`), `downloadExport(fileId)` (axios `responseType:'blob'`, returns `{blob, filename}` parsed from `content-disposition`), `parity(id,params)`, `timetableFeed(id,{format,department_id})` (json) and `timetableFeedCsv(id,…)` (blob), `audit(id,params)`.
`useExport(cycleId)` → `{start(body), state, progress, fileId, filename, download(), error}` built on `usePlanningJob`; `download()` calls `downloadExport` then `downloadBlob(blob, filename)` (`file-saver` `saveAs`).

## B3. Page (`ReportsExport.jsx`)
`PageShell title="Reports & Export" subtitle="The planning workbook, computed live"`; action: **Export to Excel** (blue, `ArrowDownTrayIcon`) → `ExportDialog`. Tabs in URL `?tab=` (default `summary`). **Visibility by scope:** admin → all tabs; non-admin (Dean/HOD) → `Summary`, `Faculty Sufficiency`, `Faculty Load` (data already scoped by the server; header shows chip "Showing: Finance, Marketing" from `scope.departments`). Guard: `PlanningGuard require="planner"`; `Parity`, `Timetable`, `Activity` wrapped in `require="admin"`. Cycle < FACULTY_ENTRY and non-admin → `EmptyState` "Reports are available once faculty entry opens".

### `ExportDialog`
Admin: radio **Full workbook (6 tabs)** | **Planning sheet only**; non-admin: fixed text "Your department(s) — Planning sheet". Checkbox "Include only department: [Select]" (admin optional). **Start export** → `useExport` → `JobProgress` ("Building sheet 3 of 6…") → success view: file name, size, **Download** button (primary) + "Expires in 24 hours"; error `Alert` with retry. Closing the dialog while running keeps the job (toast on completion with a *Download* action).

### Tab: Summary (`SummaryTab`)
Two `Card`s side by side (stack on `< lg`): **By School** and **By Department** tables with columns `School/Department · Sections · Credits` (header tooltips: "Sections = COUNTA of Course Code in the Excel — one per section row", "Credits = SUM of Credits over section rows"), bold **Grand Total** row, number formatting `toLocaleString`. Rows clickable → admin: `/planning/grid?cycle=&department=<name>`; others: `/planning/workspace?cycle=&dept=…` (resolve id via `scope.departments`). Below: `DeptBarChart` (recharts horizontal `BarChart`, credits by department, tooltips with sections; bars `#3b82f6`, top 13, sorted desc). Top strip `StatTile`s: Sections · Credits · Departments · Schools. For baseline cycles show `GoldenChecks` summary badge "Matches Excel ✓ / ✗ N differences" (links to Parity tab).

### Tab: Unique Courses (`UniqueCoursesTab`)
Table by department (`Courses`, `Credits`) + total; `Switch` **Show course list** → server-paginated table (`code, title, credits, department, area, first batch, first semester, first section, batches count`) with search. Info `Alert` (dismissible): "A course counts once even if offered to several batches. The first occurrence in the plan is used." Tiles: Unique courses · Credits · Avg sections per course (`sections_total / courses`, from Summary).

### Tab: Faculty Sufficiency (`SufficiencyTab`)
Tiles: **Total credits · Faculty required · Current strength · Gap** (red when negative, green otherwise). Table: Department · Total credits · **Required** (`⌈credits/12⌉`) · **Strength** · **Sufficiency** (cell shows number + inline mini-bar; red negative / green ≥ 0) with totals row. `SufficiencyChart`: grouped horizontal bars Required (orange) vs Strength (blue) per department. Controls: `Switch` "Count regular faculty only" (swaps the strength column to `regular_strength` and recomputes `sufficiency` client-side — pure arithmetic on returned numbers is allowed), `Switch` "Include departments without sections". `Popover` ⓘ **"How is this calculated?"**: *"Required = ⌈Total credits ÷ workload⌉ per department (workload = 12 credits per faculty, editable in Planning Console → Settings). Strength = active faculty in the department. Sufficiency = Strength − Required. Note: the original Excel's last column was typed manually and may differ."* Admin sees a link to Settings. Non-admins see only their departments.

### Tab: Faculty Load (`FacultyLoadTab`)
Header tiles from `meta.unassigned`: **TBD sections / credits**, **Missing primary**, **Unlinked names** (button → `/planning/workspace?cycle=…` with tooltip "Use *Fix unlinked names*"). Table (server-paginated, search, `Over workload only` switch, department filter for admin): Faculty · Department · Type chip · Planned (`LoadBar`) · Workload · Δ (red positive = overload) · Sections count (expand row → fetch `facultyService.load(id,cycleId)` from P8 **only if P8 merged**, else show count only). Sorted by Δ desc. Export CSV button (client-side from the loaded page — label "Export this view") using `xlsx`/CSV builder already in the project (`xlsx` dependency present).

### Tab: Faculty List (`FacultyListTab`) *(admin)*
Server-paginated table (`Sr No, Emp Code, Name, Designation, Designation with Area, Faculty of, Reporting Manager, Department, Area, Type`), search, department filter. A muted `Alert`: "DOJ and Secondary Designation exist in the Excel but not in the faculty data — those columns are blank in the export." (shown only when `meta.gaps` non-empty).

### Tab: Parity (`ParityTab`) *(admin)*
Two modes by `cycle.is_baseline`:
1. **Baseline cycle:** `GoldenChecks` — grouped list (Totals · By school · By department · Unique by department · Faculty) of rows `label · expected · actual · ✓/✗` (green/red), a header progress "27 / 27 checks pass", and *Re-run* button. Failing rows highlighted; copy-to-clipboard of failures.
2. **Any other cycle:** `Select` "Compare with baseline" (cycles where `is_baseline`), optional "Batch year shift" `NumberInput` (default 0, help "Use +1 to compare AY 2028-29 first-years with AY 2027-28") → tiles (Only in this cycle, Only in baseline, Section count differs, Capacity differs, Same) as clickable filter chips → server-paginated diff table (`batch · semester · course · baseline sections/capacity → this cycle sections/capacity · category chip`); row click → Planning Grid filtered by `q=<course_code>&batch=<batch>`.

### Tab: Timetable Readiness (`TimetableReadinessTab`) *(admin)*
Intro: "This is the hand-off to the upcoming Timetable project." Tiles: Sections · Rooms (`rooms.count`) · Largest room (seats) · **Sections larger than the largest room** (red if > 0) · **Missing sessions** (orange if > 0) · TBD primary. Table of problem rows (`needs_large_room || sessions==null`) with the reason chips. Buttons **Download JSON** / **Download CSV** (`downloadBlob`). Disabled with explanation when cycle status < SECTIONED.

### Tab: Activity (`ActivityTab`) *(admin)*
Server-paginated audit table: time (`date-fns format`), user, entity, action chip, summary; row expand fetches full `before/after` and renders the P7-style diff table (inline copy of the tiny diff component; do not import from P7 unless exported).

## B4. Tests & QA
- Unit: `reportFormat` (number/percent/delta), `downloadBlob` (calls `saveAs` with parsed filename), regular-only recompute in `SufficiencyTab` (strength 15, required 27 → −12; regular 10 → −17).
- Component: `GoldenChecks` pass/fail rendering, `ExportDialog` state machine (idle → running → done → download), tab visibility by scope (admin vs HOD), `SufficiencyChart` renders with fixture.
- Mock mode: all tabs render from fixtures with `?mock=1`.

### Manual QA
1. Baseline cycle → Parity tab shows **all golden checks green**; Summary totals read 1,799 / 4,537; Unique 909 / 2,420.
2. Export full workbook → opens in Excel: 6 tabs, same names/column order as the original; `Faculty Sufficiency` formulas recalc (change a workload in Settings, re-export, totals move).
3. HOD sees only Summary/Sufficiency/Load with only own department rows; export contains only own department rows.
4. Parity vs baseline for a generated cycle: categories & drill-through to the grid work.
5. Timetable tab flags sections larger than the biggest room; JSON/CSV downloads match the table counts.
6. Expired export (`EXPORT_EXPIRED`) → friendly message with "Re-export" button.
7. 1366×768 and phone (tables scroll inside their cards; charts hide below `sm`).

## B5. Acceptance (Part B)
- [ ] Every Part A endpoint is surfaced; non-admin tab visibility correct.
- [ ] Golden check list renders from the API (no hard-coded expectations in the UI).
- [ ] Download works with auth (no `window.open`/unauthenticated links).
- [ ] No edits to P7/P8 files; DoD in `00_UI_OVERVIEW.md` §7.

---

## Open questions to answer before/while building (owner: you)
| # | Question | Where it bites |
|---|---|---|
| Q1 | What is the true *Faculty Sufficiency* rule? (sheet's column E is hard-coded and ≠ strength − required) | A3 sufficiency, B Sufficiency tab |
| Q7 | Should *strength* count only active faculty, or everyone in the Faculty List (204)? | A3, A6 sheet 6 |
| Q9 | Where is **DOJ** / **Secondary Designation** stored? (not in `faculty`) | Faculty List sheet |
| Q10 | Should HOD/Dean see other departments' faculty feedback when picking visiting faculty? (P6 allows all planners; one config switch if not) | P6/P8 privacy |
