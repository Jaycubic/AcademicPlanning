> Read `../00_README_START_HERE.md` first. Depends on U2, U3.

# U4 — Prepare/Allocate screens: exact UX per stage
Apply to the six existing stage files. For every stage: delete the in-body "Stage N: …" heading (StageHeader already shows the title), wire the **primary action** and **Export** into `StageHeader`, use `StageEmpty/StageError/StageSkeleton`, and follow `uiStandards.md`.

## Cross-listing (`CrossListStage.jsx`)
- Purpose line: "Courses a student cannot take together. Review, add or remove rules, then agree."
- Body: single `RuleTable` with filter bar (batch, major, minor, source, status). Keep `RuleStatsRow` but reduce to 4 tiles (Active rules, Added this cycle, Disabled, Students in scope).
- Actions: **Agree & continue** (primary); *Pull latest from sheet* (secondary → opens `MasterDiffPanel` as a right drawer, never auto-applies); *Add rule* (drawer with live impact).
- Empty state: "No rules for the batches in scope — import them from the sheet or add one."

## Allocation (`AllocationStage.jsx`) — plain, no stats cards
- Purpose: "Core courses are allocated to students; electives are only tagged."
- Body = the old Course Allocation grid and nothing above it: toolbar (search, filters, column picker), segmented filter **All · Allocated · Elective tags · Conflicts**, grid, pagination. **No StatTiles, no StatsBar, no summary cards.** One muted text line under the toolbar after a run: "Last run 14:20 — N core rows · M elective tags · K conflicts."
- Actions: **Run allocation** (primary; progress via `JobProgress`), Export, row click → `AllocationStudentDetailModal` (Allocated core / Elective options / Conflicts), *Conflicts* chip opens `ConflictsDrawer` (Acknowledge only; Core can't be removed).
- Confirm there is no import from `components/annexureStudentCourses/*`.

## Course Review (`CourseReviewStage.jsx`) — stats live here
- Purpose: "Decide which courses run. Core can't be dropped; electives can be dropped or frozen."
- Top: one `StatsRow` (max 6 tiles): Active courses · Dropped · Frozen · Students · Elective tags · Courses under minimum.
- Main: toggle **By course | By batch** (course rows expand to batch rows). "Batch totals" is a collapsible table, not a second wall of cards.
- Bulk bar on selection: Drop · Freeze · Reactivate (ReasonDialog with reason code). Core rows: lock icon, actions disabled with tooltip.
- Inline editable *Projected headcount* for cohorts without student rows.

## Electives (`ElectivesStage.jsx`)
- Tabs (keep): **Courses · Students · Selections · Needs re-selection · Credit shortfall**; default Courses.
- Header stats: 5 tiles max (Tagged, Selections matched, Forced, Dropped/Frozen, Low enrolment). Hide *Credit shortfall* tab and tile until `minTermCredits` is configured (show a "Set minimum credits" hint instead).
- Selections tab embeds `ImportWizard` (Google tab `ElectivesSelection` or upload) with the status-grouped results table.
- *Force allocate…* opens `ForceAllocateDrawer`; show the skipped-because-conflict list inline after submit.

## Capacity (`CapacityStage.jsx`)
- Purpose: "Set capacity per course, reconcile, then freeze demand for sectioning."
- Stats (4): Reconciled x/y · Expected sections · Courses needing >3 sections · Drifted.
- Table: course, batch, headcount, capacity (inline edit), expected sections + sizes, reconciled checkbox, drift badge, note. Filters: department, batch, unreconciled only, over-capacity.
- Primary: **Freeze demand** (confirm dialog listing the unreconciled count).
- **Capacity policies are edited here only.** Confirm `CapacityStage` writes `plan_course_policy`; if yes the Console's `PoliciesTab` is redundant (deleted in U6); if not, port the policy form here first.

**Cross-stage:** every stage's **Export** uses `ExportMenu`; every mutation calls `onDataMutated` so the rail refreshes stale marks.
**Tests (vitest):** Allocation renders without any `StatTile`; Course Review blocks Core actions; Electives hides shortfall until configured; Capacity freeze dialog.
**Done when:** each screen matches its spec, no duplicated headings, and the Allocation screen is visibly plain.
