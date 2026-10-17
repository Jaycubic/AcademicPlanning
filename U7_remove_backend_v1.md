> Read `../00_README_START_HERE.md` first. Depends on U6 deployed **and** U8 step A (v1 cycles migrated) run by the user. Do not merge U7 before the user confirms step A.

# U7 — Remove the v1 backend
**Goal:** a single code path. No `workflow_version` branches, no legacy ledger, no pipeline endpoints the UI no longer calls.

**1. Find dead routes first** — create `server/scripts/planning/listUnusedRoutes.js`: walk `routes/planning*.js` (regex `router\.(get|post|put|patch|delete)\('([^']+)'`), extract every URL string used by `Code/src/services/**/*.js`, normalise `:param` ↔ `${…}`, and print backend routes with no frontend caller. Output goes in the PR; delete only routes the user approves from that list.

**2. Delete legacy ledger code**
`routes/annexureStudentCoursesRoutes.js`; `controllers/annexureStudentCoursesController.js`, `annexureStudentCoursesStatsController.js`, `annexureStudentCoursesStudentsController.js`; `models/AnnexureStudentCourses.js`, `models/Criteria.js` (remove from any model index); `utils/annexureStudentCoursesQueryBuilder.js`; `service/cacheAnnexureStudentCourses.js`; the `populate annexurestudentcourses` BullMQ queue/worker; the `/api/annexurestudentcourses` mount and require in `app.js` (lines ~73 and ~227); references in `scripts/refactor_redis.js`; any startup call that refills the `criteria` table. Move `IS_CORE_SQL` to `service/planning/allocation/` **only if** the new allocation code uses it (grep first).

**3. Delete the guide/pipeline v1 surface**
- Delete `routes/planningGuideRoutes.js`, `controllers/planning/guideController.js`, `service/planning/guide/*` and their mounts in `app.js`.
- **Before deleting**, move `guideController.startCycle` behaviour (create cycle + default config + prior-cycle suggestion + stage rows) into `cycleController.createCycle`, since `NewCycleDialog` (U2) posts there. Add `GET /api/planning/cycles/suggest-prior?academic_year=` returning the best prior cycle.
- `controllers/planning/pipelineController.js` + `routes/planningPipelineRoutes.js`: remove preflight, demand, copy-forward and direct-generate handlers; keep engine health, sectioning preview/apply, validate, xlsx import (surviving UI calls them — confirm with `listUnusedRoutes`).
- Delete `service/planning/demandService.js`, the v1 half of `preflightService.js` (or the file if nothing remains), and `service/planning/copyForwardService.js` **only if** `generation/copyForwardBuilder.js` is the implementation in use (grep).

**4. Remove every `workflow_version` branch (keep the v2 side)**
`pipelineController.js:66`, `generationController.js:122,137` (delete the `annexurestudentcourses` ledger check), `cycleController.js:100,150` (stop accepting the field; set DB default), `preflightService.js:22`, `generation/planPersister.js:51,120`, `generation/inputLoader.js:62` and the legacy SQL below it (~110–140), `generation/planningGenerationOrchestrator.js:110`, `workflow/stageGuard.js:29,91` (remove "legacy cycles are not gated"), `workflow/exportKit.js:73`, `models/planning/PlanCycle.js` (keep the attribute until U8 step C drops the column, then remove it).
Update `inputLoader.test.js`, `preflight` tests, `stageGuard` tests accordingly; delete tests of deleted modules.

**5. Contract & tests**
`npm run test:planning` and `npm run test:planning:contract` must pass. Update `scripts/planning/contract.allow.json` only for intentional gaps.
**Handover to user:** after deploy, run `UI_CLEANUP.sql` step B; confirm the app starts without the removed models (no `sequelize.sync` errors).
**Done when:** `grep -rn "annexurestudentcourses\|workflow_version" server --include=*.js` returns only migrations/comments.
