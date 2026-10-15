> **Before you start:** read `00_README_START_HERE.md` (rules R1–R6, assumptions A1–A5, architecture). SQL for this project is in `../WORKFLOW_MIGRATIONS.sql`.
> [← PHASE_04.md](PHASE_04.md) · [PHASE_06.md →](PHASE_06.md)

# Phase 5 — CROSSLIST stage UI (review → add / remove → agree)
**Goal:** exactly the flow the users described: after the criteria are chosen, the system pulls up the cross-listing rules for the scoped batches; the admin reviews, adds or removes, then agrees.
**Frontend (create)** `stages/CrossListStage.jsx`, `components/planning/workflow/crosslist/`: `RuleTable.jsx` (DataTable; columns Batch, Major, Minor, Course, Conflicts as chips, Source badge MASTER/MANUAL, Status; filters by batch/major/minor/course; search; row actions Disable, Remove, Restore, Edit), `RuleEditorDrawer.jsx` (course-code picker fed by Annexure codes for the scoped batches, multi-select conflicts, scope selectors, live **impact preview** from `/impact`), `MasterDiffPanel.jsx` (shown after "Pull latest from sheet": added/changed/removed with per-line Accept), `RuleStatsRow.jsx` (Rules active · Disabled · Added this cycle · Courses covered · Students in scope).
- On first open (stage `NOT_STARTED`) auto-call `snapshot`, then show the table. Top-right: **Export**, **Pull latest from sheet**, **Add rule**. Bottom bar: **"I have reviewed these rules — Agree & continue"** → `complete`, which unlocks ALLOCATION.
- Services: `crossListService.js`.
**Tests (vitest):** table filtering, editor validation (conflict list cannot contain the main course), diff accept flow.
**Done when:** a rule added in the UI appears in the export; completing the stage unlocks Allocation; later edits mark Allocation stale.
