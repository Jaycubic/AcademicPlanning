> **Before you start:** read `00_README_START_HERE.md` (rules R1–R6, assumptions A1–A5, architecture). SQL for this project is in `../WORKFLOW_MIGRATIONS.sql`.
> [← PHASE_01.md](PHASE_01.md) · [PHASE_03.md →](PHASE_03.md)

# Phase 2 — Stage engine, workflow shell, shared export & stats infrastructure
**Goal:** a cycle with `workflow_version=2` shows a stepper; stages can start/complete/reopen; upstream gating and staleness work; every stage can export.
**Backend (create)**
- `server/service/planning/workflow/stageDefinitions.js` — ordered list `[{key, label, order, upstream:[keys], owns:'data owned by the stage'}]`. Upstream map: `CROSSLIST:[SETUP]`, `ALLOCATION:[SETUP,CROSSLIST]`, `COURSE_REVIEW:[ALLOCATION]`, `ELECTIVES:[ALLOCATION,COURSE_REVIEW]`, `CAPACITY:[COURSE_REVIEW,ELECTIVES]`, `SECTIONING:[CAPACITY]`, `FACULTY:[SECTIONING]`, `FINAL:[FACULTY]`.
- `server/service/planning/workflow/stageService.js` — `getStages(cycleId)`, `startStage`, `completeStage(cycleId, key, user, {note})` (requires all upstream `COMPLETED`; stores `upstream_versions` snapshot), `reopenStage(cycleId, key, user, {reason})` (reason mandatory, audit-logged), `bumpVersion(cycleId, key, tx)` (called by every mutation service), `computeStale(stages)` (stage is stale if any upstream `data_version` > the captured one).
- `server/service/planning/workflow/stageGuard.js` — `assertEditable(cycleId, key)` → throws `409 STAGE_NOT_OPEN` unless stage is `IN_PROGRESS`/`REOPENED`; `409 CYCLE_LOCKED` if cycle `LOCKED`/baseline; `409 STAGE_BLOCKED` if upstream incomplete. Core of R6.
- `server/controllers/planning/stageController.js` and `server/routes/planningStageRoutes.js` mounted in `app.js` next to the other `/api/planning` routers:
  `GET /cycles/:id/stages`, `POST /cycles/:id/stages/:key/start`, `/complete`, `/reopen`, `GET /cycles/:id/stages/:key/export`.
- `server/service/planning/workflow/exportKit.js` — shared ExcelJS helpers: `newWorkbook(meta)`, `addInfoSheet(wb, {cycle, stage, filters, generatedBy})`, `addTableSheet(wb, name, columns, rowsIterable)` (header style, frozen header row, autofilter, column widths, numeric/date formats, streaming for >50k rows). Export registry: `registerStageExport(stageKey, async (cycle, query, wb) => void)`; each later phase registers its sheets. Reuse the styling in `service/planning/reports/xlsxExporter.js`.
- `cycleController.createCycle` (existing): accept `workflow_version` (default 2 for new cycles from the new wizard), and insert the 9 `plan_stage_state` rows in the same transaction. Keep v1 behaviour when absent.
**Frontend (create)**
- `Code/src/pages/planning/PlanningWorkflow.jsx` at route `/planning/workflow` (query `?cycle=ID&stage=KEY`), registered in `App.jsx`; make `/planning` redirect here when the selected cycle is v2, else to `/planning/console` as today. Add nav entry.
- `Code/src/components/planning/workflow/`: `StageRail.jsx` (vertical stepper: status chip, stale ⚠, lock icon for blocked), `StageHeader.jsx` (title, status, **Complete stage**, **Reopen**, **Export**), `StageGateBanner.jsx` (blocked/stale/completed messages), `StatsRow.jsx` (wraps `StatTile`, accepts `[{title,value,caption,tone}]`), `ExportMenu.jsx`, `ReasonDialog.jsx` (reused for reopen, drop, force).
- `Code/src/services/planning/workflowStageService.js`: `list`, `start`, `complete`, `reopen`, `exportUrl`.
- Stage components are lazy-loaded from `Code/src/pages/planning/workflow/stages/<Name>Stage.jsx`; the shell renders a placeholder for stages not yet built.
**Tests:** `stageService.test.js` (pure gating/stale logic with in-memory fakes: complete blocked by upstream, reopen cascades stale, version bump), vitest for `StageRail` states.
**Handover:** none (no SQL). User creates a v2 cycle and sees the stepper.
**Done when:** completing SETUP unlocks CROSSLIST; reopening it marks later stages stale; export endpoint returns a workbook with an Info sheet.
