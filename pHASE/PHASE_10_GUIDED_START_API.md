# PHASE 10 — Guided Start API: Start-Context, Readiness Checklist, One-Click Pipeline  *(backend)*

**Why this phase exists (gap found after P1–P9):** the engine works, but nothing tells a user *where to begin* or *what to do next*. Today an admin must know to open Planning Console → create a cycle → run Preflight → Demand → Copy-forward → Sectioning → Validate, in that order. Phase 10 adds the three backend pieces the guided UI (Phase 11) needs. **No existing behaviour changes**; everything here is additive and reuses services already built.

**Owner:** Member A (free after P3/P9-A) **Needs:** P1–P6 merged **Feeds:** P11
**Read first:** `00_OVERVIEW.md` §4.1–4.2; `PHASE_2_…` §4–§6 (`runPreflight`, `runDemand`, `runCopyForward`); `PHASE_3_…` §7 (`rustPlanningProxy`, `sectioningHandler`); `PHASE_5_…` §4 (submissions) ; `PHASE_9_…` A3 (exportStore). Existing: `server/workers/planning/registry.js`.

> **Antigravity prompt header:** *Do not re-implement any pipeline logic. Call the existing service functions. This phase only composes, inspects, and reports state. Every new endpoint uses the envelope, `validateToken`, `attachScope`; mutations are admin-only.*

---

## 1. Owns
```
server/service/planning/guide/startContext.js
server/service/planning/guide/readiness.js
server/service/planning/guide/readinessRules.js      (pure: state rules, table-driven)
server/service/planning/guide/pipelineRunner.js
server/workers/planning/pipelineHandler.js           (registers PIPELINE_RUN)
server/controllers/planning/guideController.js
server/routes/planningGuideRoutes.js                 (NEW file)
server/service/planning/guide/__tests__/{readinessRules,startContext,pipelineRunner}.test.js
```
Edits: `server/app.js` — add **one line** inside the PLANNING block: `app.use('/api/planning', require('./routes/planningGuideRoutes'));` ; `server/service/planning/demandService.js` and `preflightService.js` — **one addition each**: persist run metadata (§2.4). Nothing else.

---

## 2. Endpoints

### 2.1 `GET /start-context`  (any planner; admin gets the full payload)
Answers "can I start planning, for which year, and what exists already?" **without needing a cycle.** One call powers the wizard.
```json
{ "data": {
  "ledger_years": [
    { "academic_year": "2027-28", "rows": 120441, "students": 2310, "batches": ["UGLE2026","UGLE2025","UGLE2024","BDES2026","BDES2025","BDES2024"],
      "with_source_type_pct": 100, "has_cycle": false, "cycle_id": null, "criteria_enabled": true } ],
  "cycles": [ { "id": 3, "academic_year": "AY 2026-27", "status": "LOCKED", "is_baseline": false } ],
  "suggested": {
    "academic_year": "AY 2027-28",              // newest ledger year without a cycle
    "annexure_academic_year": "2027-28",
    "prior_cycle_id": 3,                         // latest non-baseline LOCKED/UNDER_REVIEW cycle, else latest baseline, else null
    "prior_reason": "Latest locked plan (AY 2026-27)",
    "default_capacity": 40 },
  "blockers": [ { "code": "NO_LEDGER", "message": "No course allocation data found. Run Course Allocation first.", "route": "/annexureStudent" } ],
  "my": { "is_admin": true } } }
```
Rules (`startContext.js`):
- `ledger_years`: `SELECT academic_year, COUNT(*), COUNT(DISTINCT student_id), COUNT(*) FILTER (WHERE source_type IS NOT NULL) FROM app.annexurestudentcourses GROUP BY academic_year ORDER BY academic_year DESC`; batches via a second grouped query. `criteria_enabled` from `app.criteria`.
- Matching a ledger year to a cycle: `cycle.annexure_academic_year === ledger.academic_year` (string-equal after trim).
- `suggested.academic_year` = `"AY " + ledger.academic_year` when the ledger value looks like `YYYY-YY`; otherwise the raw value (no guessing beyond that).
- `blockers`: `NO_LEDGER` (no rows at all), `LEDGER_NO_SOURCE_TYPE` (for the newest year: `with_source_type_pct < 100` → "Re-run Course Allocation once (needed to tell Major from Minor)" → `/annexureStudent`), `ALL_YEARS_HAVE_CYCLES` is **not** a blocker (info only: `suggested:null`).
- Non-admins receive `ledger_years` without batch lists and `suggested:null` (they cannot start cycles).

### 2.2 `POST /cycles/start`  (admin)
Creates a cycle from the suggestion in one call (wraps P1 `createCycle`, no duplicate logic).
Body `{academic_year?, annexure_academic_year?, prior_cycle_id?, default_capacity?, copy_forward?: {source:'PRIOR_CYCLE'|'FOUNDATION_CORE_PLANNING'|'NONE', faculty:'NONE'|'REGULAR_ONLY'|'ALL'}, run_pipeline?: bool}`.
All fields default from `start-context.suggested`. Stores `config.start = {copy_forward, started_by, started_at}` (so a later "Run everything" knows the user's intent). If `run_pipeline:true` → also enqueues `PIPELINE_RUN` (§2.3) and returns `{cycle, jobId}`; else `{cycle}`. `409 CYCLE_EXISTS` as P1. `400 NO_LEDGER` when the chosen annexure year has no ledger rows.

### 2.3 `POST /cycles/:id/pipeline/run`  (admin) → `202 {data:{jobId}}`
Runs the automatable front half of the plan as **one job** with step-level progress.
Body `{steps?: ['PREFLIGHT','DEMAND','COPY_FORWARD','SECTIONING','VALIDATE'] (default all applicable), copy_forward?: {...as P2 §6 opts}, sectioning_mode?: 'FILL_MISSING'|'REGENERATE_UNLOCKED' (default FILL_MISSING), stop_on: 'ERROR'|'WARN' (default 'ERROR')}`.
`pipelineRunner.run(cycleId, body, {user, onProgress})`:
1. Load cycle; status must be `DRAFT|DEMAND_READY|SECTIONED` else `409 CYCLE_STATE` (never runs on `FACULTY_ENTRY+`; the admin must move back deliberately).
2. Build the ordered step list: `PREFLIGHT` → `DEMAND` → `COPY_FORWARD` (**skipped** with `reason:'NO_SOURCE'` when `config.start.copy_forward.source==='NONE'` or neither body nor `prior_cycle_id` provides a source) → `SECTIONING` → `VALIDATE`.
3. For each step call the **existing** function: `preflightService.runPreflight`, `demandService.runDemand`, `copyForwardService.runCopyForward`, `rustPlanningProxy.apply` (`dry_run:false`, `offering_ids` omitted → all demand offerings, mode as given), `rustPlanningProxy.validate`.
4. After each step: `onProgress({step, index, total, state:'DONE'|'FAILED'|'SKIPPED', summary})` and append to `results[]`.
5. **Stop rules:** `PREFLIGHT` with blockers → stop, state `BLOCKED` (results carry the blockers). Any thrown error → stop, `FAILED` with `{code,message}`. `VALIDATE` with `ERROR` findings → job **completes** with `state:'NEEDS_ATTENTION'` (work is saved; the admin fixes data); with `stop_on:'WARN'` warnings count too.
6. Final result: `{steps:[{step,state,summary,duration_ms,warnings:[…]}], next_step_key, cycle_status}` and `config.runs.pipeline = {at, by, steps}`; `next_step_key` from `readiness` (§2.4).
7. `logAudit(entity:'CYCLE', action:'PIPELINE_RUN')`.
Concurrency: refuse to start a second pipeline for the same cycle (`409 PIPELINE_RUNNING`; track with a Redis key `planning:pipeline:<id>` TTL 30 min, deleted in `finally`). `ENGINE_DOWN` at the SECTIONING step → `FAILED` with `code:'ENGINE_DOWN'` and the earlier steps stay done.

### 2.4 `GET /cycles/:id/readiness`  (any planner, scoped)
The single source of truth for "where are we / what next". Pure rules in `readinessRules.js`, data gathered in `readiness.js` by 6–8 cheap COUNT queries (target < 300 ms).
```json
{ "data": {
  "cycle": { "id": 7, "academic_year": "AY 2027-28", "status": "SECTIONED", "is_baseline": false },
  "next_step_key": "DATA_QUALITY",
  "steps": [
    { "key": "LEDGER", "title": "Course allocation is up to date", "owner": "ADMIN", "state": "DONE",
      "metrics": {"rows": 120441, "students": 2310}, "blockers": [], "stale": false,
      "cta": {"type":"ROUTE","label":"Open Course Allocation","route":"/annexureStudent"}, "last_run_at": null },
    { "key": "DEMAND", "state": "DONE", "stale": true,
      "stale_reason": "Course allocation changed after demand was calculated — recalculate.",
      "cta": {"type":"ACTION","label":"Recalculate demand","action":"RUN_DEMAND"} }
  ],
  "roles": { "HOD": { "departments": [ {"department_id":7,"department":"Finance","status":"OPEN","pct":42} ] },
             "DEAN": { "awaiting": 3 } } } }
```
**Step catalogue (keys frozen — P11 maps icons/copy by key):**

| key | owner | DONE when | NEEDS_ATTENTION / BLOCKED when | CTA |
|---|---|---|---|---|
| `LEDGER` | ADMIN | ledger rows for `annexure_academic_year` > 0 **and** `source_type` populated | rows = 0 → BLOCKED; some `source_type` NULL → NEEDS_ATTENTION | ROUTE `/annexureStudent` |
| `SETUP` | ADMIN | `default_capacity`, strategy and workload exist (always true after create) **and** `config.settings_reviewed` (set by UI "Looks good" button, optional) | — (state `OPTIONAL` until reviewed) | ROUTE `/planning/console?tab=settings` |
| `PREFLIGHT` | ADMIN | `config.runs.preflight.ok === true` | last run had blockers → NEEDS_ATTENTION (metrics: blocker codes) | ACTION `RUN_PREFLIGHT` |
| `DEMAND` | ADMIN | `config.runs.demand` exists and `COUNT(offering WHERE source='DEMAND')>0` | `stale` when `config.runs.demand.ledger_rows !== current ledger rows` | ACTION `RUN_DEMAND` |
| `COPY_FORWARD` | ADMIN | `config.runs.copy_forward` exists | state `OPTIONAL` when `start.copy_forward.source==='NONE'` or no prior cycle | ACTION `RUN_COPY_FORWARD` |
| `SECTIONING` | ADMIN | every offering with `demand_count>0` has ≥ 1 active section **and** none flagged `needs_resection` | any of those → NEEDS_ATTENTION (metrics: `offerings_without_sections`, `needs_resection`) | ACTION `RUN_SECTIONING` |
| `DATA_QUALITY` | ADMIN | `owner_unresolved = 0` **and** latest validate has no V001/V002/V004/V010/V011/V012 ERROR (validate result cached in `config.runs.validate` by `/validate`; stale if older than the last sectioning run) | otherwise NEEDS_ATTENTION | ROUTE `/planning/console?tab=pipeline` (validate card) / `owners` |
| `OPEN_FACULTY_ENTRY` | ADMIN | `status ≥ FACULTY_ENTRY` | blocked until all previous ADMIN steps DONE/OPTIONAL | ACTION `ADVANCE_CYCLE` (to FACULTY_ENTRY) |
| `FACULTY_ENTRY` | HOD | all applicable submissions `SUBMITTED/APPROVED` | metrics `{submitted, total, pct}`; state `IN_PROGRESS` while some submitted | ROUTE `/planning/workspace` |
| `REVIEW` | DEAN | all applicable `APPROVED` | `IN_PROGRESS` when some approved; metrics `{approved,total, awaiting}` | ROUTE `/planning/review` |
| `LOCK` | ADMIN | `status==='LOCKED'` | blocked until REVIEW DONE | ACTION `LOCK_CYCLE` |
| `EXPORT` | ANY | `exportStore` has a file for this cycle created after the last audit change; otherwise `READY` (not blocking) | — | ROUTE `/planning/reports` |

State enum (frozen): `DONE | READY | IN_PROGRESS | NEEDS_ATTENTION | BLOCKED | OPTIONAL | LOCKED_OUT`. Rules: the **first** step in catalogue order whose state is not `DONE/OPTIONAL` and whose owner can act becomes `next_step_key`; `READY` = prerequisites met but not yet run. For a non-admin caller `steps` still returns all rows (so they see the whole journey) but `cta` is omitted on steps they cannot perform, and `roles.*` is scoped to their departments/schools. Baseline cycles: all steps `LOCKED_OUT` except `EXPORT` and `next_step_key:null`.

**Persisting run metadata (small edits to P2/P3 code):**
- `preflightService`/controller: after each preflight store `config.runs.preflight = {at, by, ok, blockers:[codes], ledger_rows}`.
- `demandService.runDemand`: add `ledger_rows` (total ledger rows for the AY at run time) to `config.runs.demand` (used for the stale check).
- `/cycles/:id/validate` (P3 controller): store `config.runs.validate = {at, counts, error_rules:[ids]}`.
- `sectioningHandler`: store `config.runs.sectioning = {at, by, mode, summary}`.
Use `jsonb_set`/shallow merge so concurrent writers don't clobber other `runs.*` keys.

---

## 3. Worker
`pipelineHandler.js`: `register('PIPELINE_RUN', job => pipelineRunner.run(job.data.cycleId, job.data.body, {user: job.data.user, onProgress: p => { job.updateProgress(p); global.io?.emit('planning:job',{jobId:job.id,type:'PIPELINE_RUN',state:'progress',progress:p}) }}))`.

## 4. Tests
- `readinessRules` (table-driven, ≥ 30 rows): empty ledger → LEDGER BLOCKED & next=`LEDGER`; ledger ok/no cycle runs → next=`PREFLIGHT`; demand stale; copy-forward optional; sectioning with 2 offerings missing sections; data-quality with 1 unresolved owner; FACULTY_ENTRY 3/10 submitted → IN_PROGRESS; baseline cycle; non-admin has no CTA on ADMIN steps.
- `startContext`: ledger year `2027-28` without cycle → suggested `AY 2027-28`; with cycle → `has_cycle:true`, `suggested:null` when all years used; blockers when `source_type` null.
- `pipelineRunner` (mock services): preflight blocker stops; ENGINE_DOWN at sectioning leaves steps 1–3 `DONE`; VALIDATE with errors → `NEEDS_ATTENTION` result and cycle status `SECTIONED`; second concurrent run → 409; copy-forward skipped when source `NONE`.

## 5. Acceptance checklist
- [ ] `GET /start-context` on your real DB returns the newest ledger year and the right suggested prior cycle.
- [ ] `POST /cycles/start {run_pipeline:true}` on a fresh year creates the cycle and ends with sections generated and `readiness.next_step_key === 'DATA_QUALITY'` (or `OPEN_FACULTY_ENTRY` when clean) — **without opening the Planning Console**.
- [ ] Changing the ledger (re-run Course Allocation) flips `DEMAND.stale` to true.
- [ ] Readiness responds < 300 ms on the 1,799-row baseline; non-admin gets scoped `roles` only.
- [ ] No existing endpoint changed shape (only extra keys inside `config.runs`).
