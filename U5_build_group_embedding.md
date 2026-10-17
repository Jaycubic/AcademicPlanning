> Read `../00_README_START_HERE.md` first. Depends on U2.

# U5 — Build group: embed Grid, Faculty, Review and Reports inside the stages
**Goal:** Sectioning, Faculty and Final are real screens in the cockpit, not "Open Planning Grid →" link pages (today `SectioningStage`, `FacultyStage`, `FinalStage` only show counts and links to `/planning/grid|workspace|review|reports`).

**Pattern (all four):** extract the page body into a workspace component taking `cycleId` (and scope) as **props**; it must not render `PageShell`, `CycleSwitcher` or `PlanningGuard`, and must not read the cycle from `useSearchParams`. The old page file is deleted in U6.

## Sectioning stage = Planning Grid
- `components/planning/grid/GridWorkspace.jsx` from `pages/planning/PlanningGrid.jsx` (558 lines): keep toolbar, `OfferingsTable`, `SectionsTable`, `BulkBar`, modals; drop page header and cycle state.
- `SectioningStage.jsx` becomes tabs:
  1. **Offerings & sections** — `GridWorkspace` (default).
  2. **Generate** — the one place to run sectioning: **Run sectioning** (through `generationService`, not raw `axios`), result summary, *Validate plan* (moved from `ValidateCard`) with a findings list. Engine-health banner comes from `PageShell`.
  3. **Section IDs** — `workflow/sectioning/SectionIdRulesPanel.jsx`, moved from `console/SectionIdRulesTab.jsx` (451 lines).
- Stats (4): Offerings · Sections · Offerings without sections · Validation findings.
- Primary: **Run sectioning** until sections exist, then **Complete sectioning**.
- Replace the raw `axios` calls in this stage (`/sections/unique`, `/offerings`, `/generate`) with service methods so the contract test covers them.

## Faculty stage = Faculty Assignment + submissions + course owners
- `components/planning/workspace/FacultyWorkspace.jsx` from `pages/planning/FacultyAssignment.jsx` (451 lines); props `cycleId`, `departmentId` (from scope).
- `FacultyStage.jsx` tabs: **Assign faculty** (default), **Submissions** (per-department status from `/submissions`; admin: Open for entry, Notify, Reopen), **Course owners** (`workspace/owners/OwnershipPanel.jsx` moved from `console/OwnershipTab.jsx`, with `OwnersTab`, `OwnershipCandidates`, `MapNameDialog`).
- HOD sees only *Assign faculty* for their department plus **Submit**; the rail hides other stages (U2).
- Stats (4): Sections assigned x/y · Unassigned · Departments submitted · Load warnings.

## Final stage = Review & approve + Reports + Lock
- `components/planning/review/ReviewWorkspace.jsx` from `pages/planning/DeanReview.jsx` (331 lines); `components/planning/reports/ReportsWorkspace.jsx` from `pages/planning/ReportsExport.jsx` (294 lines).
- `FinalStage.jsx` tabs: **Review & approve**, **Reports** (`ReportsTabs`), **Lock & export** (checklist: all departments approved, validation clean → **Lock cycle**, then final workbook download).
- Dean sees *Review & approve* (own school) and *Reports* only.

**Stage ↔ cycle status:** Sectioning complete ⇒ cycle may move to `FACULTY_ENTRY`; Faculty complete ⇒ `UNDER_REVIEW`; Final lock ⇒ `LOCKED`. The Console's "Advance to Under Review" button is replaced by each stage's **Complete** action calling `cycleService.transition` (backend already derives these stages from `plan_cycle.status` + `plan_submission`).
**Tests (vitest):** each workspace renders from `cycleId` without `PageShell`; HOD scope filters departments; Final tabs by role.
**Done when:** a user goes Capacity → Sectioning → Faculty → Final without leaving `/planning/:cycleId/...`.
