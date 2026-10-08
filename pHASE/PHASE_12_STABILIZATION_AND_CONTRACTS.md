# PHASE 12 — Stabilization: API Contract Alignment, Port 8078, Lookups, Error Surfacing, Smoke Tests

**Owner:** Member A (backend + scripts), Member C (frontend edits listed in §3)  **Blocks:** P13–P16 (merge this alone, first)
**Goal:** every button that exists today actually reaches a route that exists, errors are readable, and a machine proves it.
**Rule of this phase:** the **backend routes documented in Phases 1–11 are the contract.** Change the **frontend** to match them (the backend is already consumed by tests and other phases). Do not rename backend routes unless §2 says so.

> **Antigravity prompt header:** *You are fixing integration bugs. Do not refactor, do not add features. Make the minimal edits listed below, then add the two verification tools in §6 and run them. Paste their output in the PR.*

---

## 1. Port: Rust service is **8078**
| File | Change |
|---|---|
| `server/controllers/planning/cycleController.js` (~L305, `transitionCycle`) | **Delete** the inline `axios.post(\`${rustUrl}/v1/validate/cycle\`…)` block and its hard-coded `'http://127.0.0.1:8088'`. Replace with `const proxy = require('../../service/planning/rustPlanningProxy'); const resp = await proxy.validate({ cycle_id: cycle.id });` inside the same try/catch. Keep the existing behaviour: V011/V012 `ERROR` count > 0 → `409 {code:'GUARD_FAILED'}`; proxy/engine unreachable → push warning `'Validation skipped: engine offline'` (do not block). |
| `server/service/planning/rustPlanningProxy.js` | Already defaults to `8078`. Add at the top: `if (!process.env.PLANNING_RUST_URL) console.warn('[planning] PLANNING_RUST_URL not set, using http://127.0.0.1:8078')`. |
| `server/.env` / `.env.example` | `PLANNING_RUST_URL=http://127.0.0.1:8078`, `PLANNING_RUST_INTERNAL_KEY=<same as Rust INTERNAL_API_KEY>` |
| `rust-planning-service/.env`, `.env.example`, `src/config.rs` (`PORT` default), `Makefile`, `deploy/rust-planning-service.service` | Port `8078` (search for `8088` and replace). |
| Any README / docs | `grep -rn "8088" .` must return **nothing** (excluding `node_modules`, `target`, lockfiles). |

**Check:** `curl http://127.0.0.1:8078/health` → `{"status":"ok","db":true}`; `GET /api/planning/engine/health` (admin) → ok.

---

## 2. Route contract table (frontend → backend). **Edit the frontend.**

File: `src/services/planning/pipelineService.js`

| Function | Currently calls (WRONG) | Change to (backend route that exists) |
|---|---|---|
| `preflight(id)` | `POST /cycles/:id/preflight` | `POST /cycles/:id/demand/preflight` |
| `runDemand(id)` | `POST /cycles/:id/demand` | `POST /cycles/:id/demand/run` |
| `runCopyForward(id, opts)` | `POST /cycles/:id/copy-forward` | `POST /cycles/:id/copy-forward/run` |
| `importXlsx(fd)` | `POST /cycles/import` | **removed in P15** — until then `POST /import/xlsx` |
| `previewSectioning(id, body)` | `POST /cycles/:id/section-preview` | `POST /cycles/:id/sections/preview` |
| `generateSections(id, body)` | (verify) | `POST /cycles/:id/sections/generate` |
| `validate(id, body)` | (verify) | `POST /cycles/:id/validate` |
| `engineHealth()` | (verify) | `GET /engine/health` |

File: `src/services/planning/cycleService.js` — `putOwner(code, body)`: change `PATCH` → `PUT` `/course-owners/:code`. *(The whole owners area is replaced in P13; do this one-line fix now so nothing 404s meanwhile.)*

File: `src/services/planning/facultyService.js` — `listAliases(facultyId)`: change `GET /faculty/${id}/aliases` → `GET /faculty/aliases?faculty_id=${id}`.

Add **two backend aliases** so a stale cached frontend bundle doesn't break (cheap, remove in P15 cleanup if unwanted): in `planningPipelineRoutes.js` add
`router.post('/cycles/:id/demand', …sameHandlerAs('/cycles/:id/demand/run'))`. **Do not** add aliases for the other wrong URLs — fix the frontend instead.

---

## 3. Lookup service (School / Department / Area dropdowns)

File: `src/services/planning/lookupService.js`.
- Real legacy routes (from `app.js`): `/api/school`, `/api/department`, `/api/area`. Replace `'../schools'`, `'../departments'`, `'../areas'` with `'../school'`, `'../department'`, `'../area'`.
- **Normalise payloads** (legacy controllers return raw arrays/objects; `school` and `department` use `description`, `area` uses `name`). Export exactly:
```js
schools()      → [{ id, name: description, code, school_id: null }]
departments()  → [{ id, name: description, school_id }]
areas()        → [{ id, name, department_id }]
```
Handle both `res.data` as array and `{data:[…]}`; on failure throw `PlanningApiError` (do not swallow with `.catch(()=>[])` in the *service*; callers decide).
- Search the callers (`OfferingEditModal`, `OwnersTab` (replaced in P13), `PoliciesTab`, `FacultyAssignment`, `DeanReview`, `ReportsExport`) for `.name`/`.description` assumptions; after normalisation every caller reads `.name`. Remove `lookupService.schools?.()?.then?.(...)` optional-chaining hacks in `DeanReview.jsx` (they hide real failures).

---

## 4. Make errors readable (fixes "Demand run failed — Request failed with status code 404")

1. `src/services/planning/http.js`: on any axios error build `PlanningApiError{ status, code, message: serverBody.message ?? serverBody.error ?? err.message, details, url, method }`. For `status===404` **and** no `code` in the body set `code:'ROUTE_NOT_FOUND'` and `message:'The server has no endpoint ' + method + ' ' + url + '. This is a bug — please report it.'` (so contract bugs identify themselves).
2. `src/utils/planning/describeError.js`: add cases `ROUTE_NOT_FOUND`, `PREFLIGHT_FAILED`, `PIPELINE_RUNNING`, `GUARD_FAILED`, `ENGINE_DOWN`, `NO_LEDGER`; unknown codes show `message` **and** the HTTP status in small text. Never show only the axios default message.
3. Job cards (`DemandCard`, `CopyForwardCard`, `SectioningCard`, `PreflightCard`, `PipelineRunPanel`): in the `catch`, call `describeError(err)` and render `title` + `description` (they currently show a fixed title + raw message). When a **job** fails (`planning:job` `failed`), show `error.message` (worker already forwards it); add the job `type` and a "Copy details" button that copies `{jobId,type,error,time}` to the clipboard.
4. `usePlanningJob`: if neither socket nor polling returns a terminal state within 10 min, set state `TIMEOUT` and show "Still running or stuck — check the server log"; keep polling cleanup on unmount (verify no interval leak).

---

## 5. Worker / job sanity (things that cause silent "nothing happens")
Verify and fix if wrong (each is a 1–3 line check):
- `server/app.js` requires `./workers/planningWorker` **and** `workers/planning/registry.js` auto-loads **every** `*Handler.js` (`demandHandler`, `sectioningHandler`, `pipelineHandler`, `exportHandler`, `notifyHandler`, `feedbackIndexHandler`). Log at boot: `[planning] handlers: DEMAND_RUN, COPYFWD_RUN, XLSX_IMPORT, SECTIONING_APPLY, PIPELINE_RUN, EXPORT_XLSX, NOTIFY, FEEDBACK_INDEX_REFRESH`. A missing name here = a job that never completes.
- Redis reachable (`PING`) at boot; if not, log a **loud** error and return `503 {code:'QUEUE_DOWN'}` from enqueue endpoints (add this to `addPlanningJob` callers via one helper `assertQueueUp()`).
- Handler job names equal the names passed to `addPlanningJob` (typo check, case-sensitive).
- All 11 planning route files are mounted exactly once in `app.js` (the P1 block + `planningGuideRoutes`); no duplicate mount of the same path with different auth.

---

## 6. Verification tools (**required deliverables**)

### 6.1 Contract test — `scripts/planning/checkContract.js` (Node, no deps beyond `fs`) and `npm run test:planning:contract`
1. Parse every `src/services/planning/*.js` for `api('METHOD', <template>)` / `upload(<template>)` calls (regex as in this phase's diff; normalise `${…}` → `:p`, strip query strings, resolve leading `'../x'` to `/api/x`).
2. Parse every `server/routes/planning*Routes.js` for `router.<method>('<path>')` (normalise `:name` → `:p`).
3. Print a table of **unmatched frontend calls** and **unused backend routes**; **exit 1** if any frontend call is unmatched (except an explicit allow-list file `scripts/planning/contract.allow.json` with a reason per entry).
4. Legacy `../x` lookups are checked against `app.use('/api/x'` lines in `app.js`.
Put the script in `server/scripts/planning/` and add a root-level npm script in **both** `package.json` files that runs it with the right relative paths (`CONTRACT_FE_DIR`, `CONTRACT_BE_DIR` env vars).

### 6.2 Smoke script — `server/scripts/planning/smoke.js`
`node server/scripts/planning/smoke.js --base http://localhost:5000 --user <admin> --pass <pw>` (login via the existing auth endpoint, keep cookie + `x-device-id`). Sequentially calls and asserts HTTP 2xx / expected code, printing ✓/✗ per line, exit 1 on any ✗:
```
GET  /engine/health
GET  /start-context
GET  /cycles
POST /cycles                         {academic_year:"AY SMOKE-TEST"}                (201 or 409 CYCLE_EXISTS → continue)
GET  /cycles/:id/readiness
POST /cycles/:id/demand/preflight
POST /cycles/:id/demand/run          → poll GET /jobs/:jobId until completed|failed (max 120 s)
POST /cycles/:id/copy-forward/run    {source:"NONE"}?  (skip if no prior cycle)
POST /cycles/:id/sections/preview    {mode:"FILL_MISSING"}
GET  /cycles/:id/offerings?limit=5
GET  /cycles/:id/sections?limit=5
GET  /course-owners?limit=5
GET  /cycles/:id/summary/school
GET  /cycles/:id/summary/department
GET  /cycles/:id/summary/faculty-sufficiency
GET  /school   GET /department   GET /area        (legacy lookups, under /api not /api/planning)
```
Cleanup: if the script created `AY SMOKE-TEST`, delete it at the end via a hidden admin-only script call `DELETE /cycles/:id` **only when** `status==='DRAFT'` (add that endpoint guard in `cycleController` if missing — 10 lines, audited).
Put the exact console output in the PR.

---

## 7. Acceptance checklist
- [ ] `npm run test:planning:contract` → **0 unmatched** frontend calls.
- [ ] `smoke.js` → all ✓ on a dev DB (including demand job completing).
- [ ] Clicking **Calculate demand** in the Console no longer returns 404; failure (if any) shows a human title + the server's message.
- [ ] School/Department/Area dropdowns populate (Offering edit modal, Policies tab).
- [ ] `grep -rn 8088` returns nothing; engine health green on 8078.
- [ ] Only the files named in this doc changed (`git diff --stat` pasted).
