> Read `../00_README_START_HERE.md` first. Depends on U2.

# U3 — Setup stage absorbs the Console's configuration
**Goal:** everything an admin configures *before* allocation is one scrolling page with four sections. The Console's Settings and Import tabs disappear into it.

**Layout of `SetupStage.jsx` (replace the current three headings)**
1. **Scope** — batches to plan (checkbox list with student counts, from `setupService`). Already exists as "Cohort / Batch Scope"; keep, restyle as a compact table.
2. **Course attribute rules** — which Annexure attributes are *mandatory (allocate)* vs *elective (tag)* (two chip lists). Keep.
3. **Cycle defaults** — *new*: `workflow/setup/CycleDefaultsSection.jsx`, moved from `console/SettingsTab.jsx` (357 lines). Keep only fields the workflow still reads (default capacity, min tail ratio, section split policy, faculty-entry settings). Drop anything tied to the old pipeline (copy-forward toggles, demand options, ledger academic year). Saves through `cycleService.update(cycle.id, payload)` as today. Verify each field against `service/planning/planningConfig.js`; delete fields with no reader.
4. **Prior cycle & baseline import** — *new*: `workflow/setup/BaselineImportSection.jsx`, moved from `console/ImportTab.jsx`. Shows prior cycle (select), and "Import a plan workbook as baseline" (xlsx upload → `pipelineService.importXlsx`). Wording: "Use a previous year's plan as the starting reference. Imported plans are read-only baselines."
5. **Readiness** — the existing "Data Readiness Findings" list becomes the stage's checklist: blockers (red) must be zero to **Complete stage**; warnings (amber) don't block. Each finding has a "How to fix" link (e.g. to `/majorminor` for undeclared majors, `/annexure` for missing rows). No stat cards.

**Remove from the stage body:** the duplicated heading "Stage N: …" (StageHeader already shows it). Apply the same removal in every stage in U4.
**Primary action:** **Complete setup** (disabled with tooltip while blockers exist).
**Export sheets:** Scope, Readiness, Students per batch (already registered in Phase 3).
**Backend:** none new; confirm `setupService` exposes cycle defaults (else reuse `PATCH /cycles/:id`).
**Tests (vitest):** blockers disable completion; defaults form saves; baseline import shows result summary.
**Done when:** an admin can create a cycle, set scope/defaults/prior cycle, see readiness and complete Setup without visiting any other page.
