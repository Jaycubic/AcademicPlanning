> **Before you start:** read `00_README_START_HERE.md` (rules R1–R6, assumptions A1–A5, architecture). SQL for this project is in `../WORKFLOW_MIGRATIONS.sql`.
> [← 00_README_START_HERE.md](../00_README_START_HERE.md) · [PHASE_02.md →](PHASE_02.md)

# Phase 1 — Schema, models, migrations
**Goal:** all tables exist and are modelled. No behaviour yet.
**Create**
- `server/db/migrations/workflow_v2/001_stage_state.sql` … `007_backfill.sql` — split `WORKFLOW_MIGRATIONS.sql` by its numbered blocks, unchanged.
- Models in `server/models/planning/`: `PlanStageState.js`, `PlanCrossListingRule.js`, `PlanAllocation.js`, `PlanAllocationRun.js`, `PlanCourseDecision.js`, `PlanCapacityReview.js`, `PlanElectiveImport.js`, `PlanElectiveSelection.js`. Follow `PlanOffering.js` (`schema:'app'`, explicit `tableName`, `underscored`, `timestamps:false` where the SQL manages `updated_at`). Model fields/CHECK values must match the SQL exactly (`isIn` validators).
- Register all in `server/models/planning/index.js` with associations: `PlanCycle.hasMany(...)` for each, `PlanElectiveImport.hasMany(PlanElectiveSelection)`.
- `server/models/planning/PlanCycle.js`: add `workflow_version` (SMALLINT, default 1).
**Do not** call `sequelize.sync({alter:true})`; the SQL is the source of truth.
**Tests:** `server/models/planning/__tests__/workflowModels.test.js` — assert each model's `tableName`, `schema`, and that attribute names equal the column lists in the SQL (parse the SQL file with a regex).
**Handover to user:** run migrations 001–007 in order; then the VERIFY queries at the bottom of the SQL file.
**Done when:** `node --check` clean, model test green, user confirms 9 stage rows per cycle.
