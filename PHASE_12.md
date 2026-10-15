> **Before you start:** read `00_README_START_HERE.md` (rules R1–R6, assumptions A1–A5, architecture). SQL for this project is in `../WORKFLOW_MIGRATIONS.sql`.
> [← PHASE_11.md](PHASE_11.md) · (last phase)

# Phase 12 — Hand-off to sectioning/faculty/final, hardening, clean-up, rollout
**12A. Switch the engine inputs (backend)**
- `service/planning/generation/inputLoader.js` `loadDemandInputs`: when `cycle.workflow_version = 2`, read from `app.v_plan_course_headcount` joined to `plan_course_decision` (exclude DROPPED/FROZEN) plus `plan_capacity_review.projected_headcount`; v1 cycles keep the legacy SQL. Same switch in `preflightService.js`, `demandService.js`, `guide/startContext.js`, `guide/readiness.js`, `guideController.js`, `generationController.js` (every place that queries `annexurestudentcourses`). Update `inputLoader.test.js` accordingly.
- **Sectioning from reconciled demand:** `generatePlan`/orchestrator skip demand rebuild for v2 (the Phase 11 freeze already created offerings); run only Rust sectioning for offerings with `source='DEMAND'`.
- **Carry over the engine defects found earlier** (full detail in `DETERMINISTIC_FIX_PHASES.md`): (1) copy-forward must produce offerings and **must not be sent to Rust or have its sections overwritten** — `sectioningPayload.js` filter + `applySectioningResult.js` pass-through for `COPY_FORWARD`; (2) load the prior cycle (`prior_cycle_id` auto-suggestion in `cycleController.createCycle`/`guideController`); (3) real section-ID prefixes in `buildSectionPrefix` (`UGSEM`, `UGTERM`, `PGTERM`, `PGPEIT`, `MSCSEM`, `PHDSEM`) and the "letter only when >1 section" rule; (4) fail loudly when a demand batch has no rows (`preflightService` blocker). **Skip** the earlier "uptake calibration" phase: real elective selections replace it.
- Stage mapping: `SECTIONING` completes when sections exist for every ACTIVE offering; `FACULTY` is `plan_submission` approval of all departments; `FINAL` = lock. Add these three to `stageService` as **derived** completions (read from `plan_cycle.status` / `plan_submission`) so the stepper reflects them; keep `/planning/grid`, `/planning/workspace`, `/planning/review`, `/planning/reports` pages, entering from the stepper with the cycle preselected. Gate them with `stageGuard` (read-only until CAPACITY complete).
**12B. Hardening**
- Concurrency: one `ALLOCATION_RUN` per cycle (check for QUEUED/RUNNING), advisory lock `pg_try_advisory_xact_lock(cycle_id)` in handlers; mutation endpoints use transactions and `SELECT … FOR UPDATE` on `plan_stage_state`.
- Performance: confirm indexes by `EXPLAIN` queries the user runs (provide them); paginate everything; cap export memory with ExcelJS streaming writer.
- Permissions: all mutations `requireAdmin`; reads respect `attachScope`; add `GRID_READ`-style actions in `permissionGate.js` for the new read endpoints so deans/HODs see only their department rows in Course Review.
- Audit coverage test: every mutation service writes `plan_audit_log` with `change_set_id`.
**12C. Clean-up (after user sign-off, in a separate commit)**
- Mark deprecated (header comment + removal ticket, do not delete yet): `annexureStudentCoursesController.populate` TRUNCATE path, `AnnexureStudent.jsx`'s populate modal, `service/planning/demandService.js` (legacy demand run) vs the generation path, `copyForwardService.js` vs `generation/copyForwardBuilder.js`, my earlier `generation/annexureFallbackDemand.js` (not needed in v2), one-off scripts in `server/scripts/planning/` (`buildGolden2026_27.js`, `discovery.js`, `smoke*.js`, `verify*.js`) → move to `scripts/planning/_archive/`.
- Tests: keep the 51 existing planning tests green; delete only tests whose subject is removed, never to make a build pass.
**12D. Runbook & rollout**
- `docs/WORKFLOW_V2_RUNBOOK.md`: stage-by-stage admin guide with screenshots placeholders, reopen rules, export list.
- Rollout: deploy code (v1 unaffected) → run migrations → create the AY 2027-28 v2 cycle (new id; cycle 6 stays as a reference) → walk SETUP→CAPACITY → compare the frozen demand export against the golden workbook → proceed to sectioning.
**Handover to user:** SQL: none new (optionally `CREATE INDEX` suggestions from EXPLAIN results).
**Done when:** a v2 cycle runs end-to-end SETUP→FINAL without touching `annexurestudentcourses`; cycle 6 (v1) still opens and behaves as before.
