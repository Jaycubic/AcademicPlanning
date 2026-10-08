# PHASE 1 — Foundation (schema, models, cycle/config API, shared utilities, stubs)

**Owner:** Member A  **Blocks:** everything  **Target:** 2–3 working days
**Read first:** `00_OVERVIEW.md` (all), then these existing files only: `server/app.js`, `server/models/index.js`, `server/models/AnnexureStudentCourses.js`, `server/controllers/annexureStudentCoursesController.js` (the `populate` SQL only), `server/models/Annexure.js`, `server/models/Faculty.js`, `server/routes/sectionCodingRoutes.js` (pattern).

> **Antigravity prompt header:** *You are implementing Phase 1 of the Academic Planning Engine. Follow this document literally. Do not modify any file not listed under "Owns" or "Edits". After each Task run its Check. Do not invent tables or endpoints.*

---

## 1. Owns (create) / Edits (modify)

**Create**
```
server/scripts/planning/discovery.js
server/scripts/planning/seedSectionIdRules.js
server/scripts/planning/seedCourseOwnersFromXlsx.js
server/db/planning/001_planning_schema.sql
server/db/planning/002_annexure_student_courses_source.sql
server/models/planning/index.js
server/models/planning/PlanCycle.js
server/models/planning/PlanCoursePolicy.js
server/models/planning/PlanSectionIdRule.js
server/models/planning/PlanCourseOwner.js
server/models/planning/PlanOffering.js
server/models/planning/PlanSection.js
server/models/planning/PlanSectionFaculty.js
server/models/planning/PlanSubmission.js
server/models/planning/PlanFacultyAlias.js
server/models/planning/PlanAuditLog.js
server/service/planning/auditLogger.js
server/service/planning/planningConfig.js
server/service/planning/semesterParser.js
server/service/planning/sectionLetters.js
server/service/planning/sectionIdBuilder.js
server/service/planning/capacityResolver.js
server/service/planning/normalizers.js
server/service/planning/__fixtures__/section_id_vectors.json
server/service/planning/__tests__/*.test.js     (one per service file above)
server/controllers/planning/cycleController.js
server/controllers/planning/policyController.js
server/controllers/planning/ruleController.js
server/controllers/planning/ownerController.js
server/routes/planningCycleRoutes.js            (FULL implementation)
server/routes/planningPipelineRoutes.js         (STUB → owned by P2/P3)
server/routes/planningGridRoutes.js             (STUB → P4)
server/routes/planningWorkflowRoutes.js         (STUB → P5)
server/routes/planningFacultyRoutes.js          (STUB → P6)
server/routes/planningReportRoutes.js           (STUB → P9)
server/queues/planningQueue.js
server/workers/planningWorker.js
server/workers/planning/registry.js
```
**Edit**
```
server/app.js                                   (one marked block, Task 9)
server/models/AnnexureStudentCourses.js         (+2 fields, Task 7)
server/controllers/annexureStudentCoursesController.js   (3 SELECTs, Task 7)
```
Stub route files contain only:
```js
const express = require('express'); const router = express.Router();
// OWNER: Phase N — fill in. Do not add routes from other phases here.
module.exports = router;
```

---

## 2. Task 0 — Data discovery (do this FIRST; it decides several defaults)

**File:** `server/scripts/planning/discovery.js` — run `node server/scripts/planning/discovery.js > server/scripts/planning/out/discovery_report.md`.
Uses `server/config/connection.js` and raw `sequelize.query(..., {type: QueryTypes.SELECT})`. Read-only. **Never print emails or names of people** (counts only). Sections to emit (Markdown tables):

1. `annexure`: `SELECT DISTINCT academic_year`, `DISTINCT batch`, `DISTINCT semester` (with counts); capacity histogram (`capacity, COUNT(*)`); count where `capacity=0`; `DISTINCT attribute`; `DISTINCT category`; `DISTINCT course_type`; 20 sample rows for `batch ILIKE 'UGLE2026%'`.
2. `studentsmajorminor`: per `batch`: total, `major IS NULL/''`, `minor IS NULL/''`, `secondary_major` non-null counts.
3. `annexurestudentcourses`: `DISTINCT academic_year`, row count, `DISTINCT batch`.
4. `section_coding`: **all rows** (`code`, `section_alphabet`) — this tells us how letters are actually stored (Q5).
5. `faculty`: `DISTINCT active`, `DISTINCT regular_visiting`, count by `department_id`, count `workload IS NOT NULL`.
6. `hod`: `DISTINCT active`; count with non-empty email. `school`: count with non-empty `email_id`. `users`: count with non-empty email.
7. `end_term_sem_faculty_feedback`: `DISTINCT term` (top 10 by recency), **15 sample `course_offering` strings**, count of rows, count of distinct `primary_faculty_full_name`.
8. `classroom_master`: `DISTINCT classroom_type`, capacity sample (it is TEXT).
9. `foundation_core_planning`: `DISTINCT academic_year`, `DISTINCT batch`, rows per year.
10. `department`/`school`/`area`: names with ids (no people).

**Deliverable:** commit the report. **Decision hooks:** (a) if `section_coding` already holds `A,B,C…` use them as the letter source (`sectionLetters.js` loads them); (b) format of `annexure.academic_year` (e.g. `2027-28` vs `AY 2027-28`) → fills `plan_cycle.annexure_academic_year` default; (c) `faculty.active` truthy tokens → `config.strength_filter.active_values`; (d) `course_offering` string format → input for P6 matching.

---

## 3. Task 1 — Database schema

### 3.1 `server/db/planning/001_planning_schema.sql` (idempotent, schema `app`)
Write exactly these tables (`CREATE TABLE IF NOT EXISTS`, then indexes `IF NOT EXISTS`). Types are final.

```sql
CREATE TABLE IF NOT EXISTS app.plan_cycle (
  id SERIAL PRIMARY KEY,
  academic_year TEXT NOT NULL UNIQUE,              -- display, e.g. 'AY 2027-28'
  annexure_academic_year TEXT NOT NULL,            -- value used to filter annexure/annexurestudentcourses
  status TEXT NOT NULL DEFAULT 'DRAFT'
    CHECK (status IN ('DRAFT','DEMAND_READY','SECTIONED','FACULTY_ENTRY','UNDER_REVIEW','LOCKED')),
  is_baseline BOOLEAN NOT NULL DEFAULT FALSE,      -- TRUE for the imported Excel plan (golden reference)
  prior_cycle_id INTEGER REFERENCES app.plan_cycle(id),
  default_capacity INTEGER NOT NULL DEFAULT 40 CHECK (default_capacity BETWEEN 1 AND 1000),
  min_tail_ratio NUMERIC(3,2) NOT NULL DEFAULT 0.75 CHECK (min_tail_ratio BETWEEN 0.10 AND 1.00),
  sectioning_strategy TEXT NOT NULL DEFAULT 'FILL_THEN_REBALANCE' CHECK (sectioning_strategy IN ('FILL_THEN_REBALANCE','EVEN')),
  workload_credits_per_faculty INTEGER NOT NULL DEFAULT 12,
  config JSONB NOT NULL DEFAULT '{}'::jsonb,       -- see planningConfig.js
  created_by INTEGER, locked_at TIMESTAMPTZ, locked_by INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS app.plan_course_policy (
  id SERIAL PRIMARY KEY,
  cycle_id INTEGER NOT NULL REFERENCES app.plan_cycle(id) ON DELETE CASCADE,
  batch TEXT, course_code TEXT, area TEXT,         -- at least one NOT NULL (CHECK below)
  capacity INTEGER CHECK (capacity IS NULL OR capacity BETWEEN 1 AND 1000),
  min_tail_ratio NUMERIC(3,2), notes TEXT,
  created_by INTEGER, updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (batch IS NOT NULL OR course_code IS NOT NULL OR area IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_plan_policy_scope ON app.plan_course_policy
  (cycle_id, COALESCE(batch,''), COALESCE(course_code,''), COALESCE(area,''));

CREATE TABLE IF NOT EXISTS app.plan_section_id_rule (
  id SERIAL PRIMARY KEY,
  priority INTEGER NOT NULL,                       -- lower = evaluated first
  batch_regex TEXT NOT NULL,                       -- JS/Rust-compatible regex, anchored
  unit_regex TEXT NOT NULL DEFAULT '.*',           -- matched against parsed unit: SEM | TERM | SUMMER
  program_prefix TEXT NOT NULL,                    -- 'UG','PG','MSC','PHD','PGPEI'
  unit_token TEXT NOT NULL,                        -- 'SEM','TERM','T'
  number_mode TEXT NOT NULL CHECK (number_mode IN ('FROM_SEMESTER','FIXED')),
  fixed_number INTEGER,
  enabled BOOLEAN NOT NULL DEFAULT TRUE, notes TEXT
);

CREATE TABLE IF NOT EXISTS app.plan_course_owner (   -- authoritative default owner per course code
  id SERIAL PRIMARY KEY,
  course_code TEXT NOT NULL UNIQUE,
  area TEXT NOT NULL, department TEXT NOT NULL, school TEXT NOT NULL,
  area_id INTEGER REFERENCES app.area(id), department_id INTEGER REFERENCES app.department(id), school_id INTEGER REFERENCES app.school(id),
  source TEXT NOT NULL DEFAULT 'XLSX',             -- XLSX | MANUAL | PRIOR_PLAN
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS app.plan_offering (
  id SERIAL PRIMARY KEY,
  cycle_id INTEGER NOT NULL REFERENCES app.plan_cycle(id) ON DELETE CASCADE,
  batch TEXT NOT NULL, semester TEXT NOT NULL,     -- semester = raw label e.g. 'Term-4'
  semester_unit TEXT, semester_no INTEGER,         -- parsed (semesterParser)
  course_code TEXT NOT NULL, course_title TEXT NOT NULL,
  credits NUMERIC(4,1) NOT NULL,
  area TEXT, department TEXT, school TEXT,         -- owner snapshot (Excel K/L/M)
  department_id INTEGER, school_id INTEGER,        -- resolved FKs (may be NULL → V011)
  major_attribute TEXT, minor_attribute TEXT,      -- 'Core' | 'Elective' | 'Foundation Core' | 'Capstone' | '-'
  demand_count INTEGER NOT NULL DEFAULT 0,
  major_demand INTEGER NOT NULL DEFAULT 0, secondary_major_demand INTEGER NOT NULL DEFAULT 0, minor_demand INTEGER NOT NULL DEFAULT 0,
  capacity_resolved INTEGER,                       -- result of capacityResolver at last (re)section
  sessions INTEGER,                                -- from annexure.sessions (timetable readiness)
  source TEXT NOT NULL CHECK (source IN ('DEMAND','COPY_FORWARD','MANUAL','XLSX')),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','CANCELLED')),
  flags JSONB NOT NULL DEFAULT '{}'::jsonb,        -- e.g. {"attribute_mixed":true,"owner_unresolved":true}
  annexure_id INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (cycle_id, batch, semester, course_code)
);
CREATE INDEX IF NOT EXISTS ix_plan_offering_cycle_dept ON app.plan_offering (cycle_id, department_id);
CREATE INDEX IF NOT EXISTS ix_plan_offering_cycle_code ON app.plan_offering (cycle_id, course_code);

CREATE TABLE IF NOT EXISTS app.plan_section (
  id SERIAL PRIMARY KEY,
  cycle_id INTEGER NOT NULL REFERENCES app.plan_cycle(id) ON DELETE CASCADE,
  offering_id INTEGER NOT NULL REFERENCES app.plan_offering(id) ON DELETE CASCADE,
  -- denormalised for grid speed (kept in sync by services; never edit directly):
  batch TEXT NOT NULL, semester TEXT NOT NULL, course_code TEXT NOT NULL,
  seq INTEGER NOT NULL,                            -- 1-based order within offering
  section_id TEXT,                                 -- 'UGSEM3A' | bare 'UGSEM3' | NULL (unassignable)
  section_letters TEXT,                            -- 'A' | 'ABCD' (merged) | NULL
  merged_letters TEXT[],                           -- NULL unless merged
  is_merged BOOLEAN NOT NULL DEFAULT FALSE,
  capacity INTEGER CHECK (capacity IS NULL OR capacity BETWEEN 1 AND 1000),
  enrolled INTEGER NOT NULL DEFAULT 0,             -- students the engine placed (0 for copy-forward)
  major_attribute TEXT, minor_attribute TEXT,      -- override of offering values; NULL = inherit
  remark TEXT,
  source TEXT NOT NULL CHECK (source IN ('ENGINE','COPY_FORWARD','MANUAL','XLSX')),
  locked BOOLEAN NOT NULL DEFAULT FALSE,           -- engine must not touch
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','CANCELLED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (offering_id, seq)
);
CREATE INDEX IF NOT EXISTS ix_plan_section_cycle ON app.plan_section (cycle_id, status);
CREATE INDEX IF NOT EXISTS ix_plan_section_offering ON app.plan_section (offering_id);
CREATE INDEX IF NOT EXISTS ix_plan_section_sid ON app.plan_section (cycle_id, section_id);

CREATE TABLE IF NOT EXISTS app.plan_section_faculty (
  id SERIAL PRIMARY KEY,
  section_pk INTEGER NOT NULL REFERENCES app.plan_section(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('PRIMARY','SECONDARY')),
  faculty_id INTEGER REFERENCES app.faculty(id) ON DELETE SET NULL,
  faculty_name_raw TEXT,                           -- what the HOD typed / Excel had ('TBD', 'Prof. X')
  is_tbd BOOLEAN NOT NULL DEFAULT FALSE,
  is_new BOOLEAN NOT NULL DEFAULT FALSE,           -- 'New Visiting Faculty member'
  employment_type TEXT,                            -- Regular | Visiting | Adjunct | Academic Specialist
  credits NUMERIC(4,1),
  assigned_by INTEGER, assigned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (section_pk, role)
);
CREATE INDEX IF NOT EXISTS ix_plan_sf_faculty ON app.plan_section_faculty (faculty_id);

CREATE TABLE IF NOT EXISTS app.plan_submission (
  id SERIAL PRIMARY KEY,
  cycle_id INTEGER NOT NULL REFERENCES app.plan_cycle(id) ON DELETE CASCADE,
  department_id INTEGER NOT NULL REFERENCES app.department(id),
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','SUBMITTED','RETURNED','APPROVED')),
  submitted_by INTEGER, submitted_at TIMESTAMPTZ,
  reviewed_by INTEGER, reviewed_at TIMESTAMPTZ, review_note TEXT,
  completeness JSONB NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE (cycle_id, department_id)
);

CREATE TABLE IF NOT EXISTS app.plan_faculty_alias (
  id SERIAL PRIMARY KEY,
  alias_norm TEXT NOT NULL UNIQUE,                 -- normalizers.normalizeName(raw)
  faculty_id INTEGER NOT NULL REFERENCES app.faculty(id) ON DELETE CASCADE,
  confirmed_by INTEGER, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS app.plan_audit_log (
  id BIGSERIAL PRIMARY KEY,
  cycle_id INTEGER, entity TEXT NOT NULL, entity_id TEXT, action TEXT NOT NULL,
  before JSONB, after JSONB, user_id INTEGER, username TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_plan_audit_cycle ON app.plan_audit_log (cycle_id, created_at DESC);
```
> `department`, `area`, `school`, `faculty` are existing tables in schema `app` (confirm table names with discovery; `Department` → `app.department`, etc., per their models).

### 3.2 `002_annexure_student_courses_source.sql`
```sql
ALTER TABLE app.annexurestudentcourses ADD COLUMN IF NOT EXISTS source_type TEXT;   -- 'MAJOR'|'SECONDARY_MAJOR'|'MINOR'
ALTER TABLE app.annexurestudentcourses ADD COLUMN IF NOT EXISTS annexure_id INTEGER;
CREATE INDEX IF NOT EXISTS ix_asc_ay_batch_sem_code ON app.annexurestudentcourses (academic_year, batch, semester, course_code);
```
**Check:** run both files on a dev DB twice — second run must be a no-op.

---

## 4. Task 2 — Sequelize models (`server/models/planning/`)
Copy the style of `server/models/Annexure.js` exactly: `sequelize.define('plan_x', {...}, { schema:'app', tableName:'plan_x', timestamps:false (we manage created_at/updated_at columns explicitly with defaultValue NOW), underscored:true })`. Column names/types must mirror §3.1 one-to-one. Use `DataTypes.TEXT`, `DataTypes.INTEGER`, `DataTypes.DECIMAL(4,1)`, `DataTypes.JSONB`, `DataTypes.ARRAY(DataTypes.TEXT)`.
**Important:** DECIMAL returns strings from `pg` — in every model add a getter that `parseFloat`s `credits`, `min_tail_ratio`.

`server/models/planning/index.js`:
- `require` all 10 models, define associations, export `{ PlanCycle, … }`:
  - `PlanCycle.hasMany(PlanOffering, {foreignKey:'cycle_id', onDelete:'CASCADE'})`, `PlanOffering.belongsTo(PlanCycle…)`
  - `PlanOffering.hasMany(PlanSection, {foreignKey:'offering_id', as:'sections'})`, reverse `as:'offering'`
  - `PlanSection.hasMany(PlanSectionFaculty, {foreignKey:'section_pk', as:'faculty'})`
  - `PlanSectionFaculty.belongsTo(require('../Faculty'), {foreignKey:'faculty_id', as:'facultyRecord'})`
  - `PlanCycle.hasMany(PlanSubmission …)`, `PlanCycle.hasMany(PlanCoursePolicy …)`
- This file is `require`d once from `app.js` (Task 9) so `sequelize.sync()` registers the tables. Do **not** modify `server/models/index.js`.

---

## 5. Task 3 — Shared services (pure functions; each with Jest/Node-test file)

> Check which test runner `server/package.json` uses; if none, use the built-in `node:test` and add script `"test:planning": "node --test server/service/planning/__tests__"`.

### 5.1 `normalizers.js`
- `normalizeSemester(raw)` → trims, collapses spaces, **canonical label** `'Term 4'` for `Term-4`/`term 4`; `Sem-3` stays `Sem-3`; `Sem-1/2` stays; `Summer Term` stays. Returns `{label, unit, no, range}` where `unit ∈ {'SEM','TERM','SUMMER',null}`, `no` integer or `null`, `range` `[a,b]|null`. Cases: `'Sem-3'→{SEM,3}`, `'Term-4'→{TERM,4}`, `'Term 4'→{TERM,4}`, `'Sem-1/2'→{SEM,null,[1,2]}`, `'Sem 3/4'→{SEM,null,[3,4]}`, `'Summer Term'→{SUMMER,null}`, `null/''→{unit:null}`.
- `normalizeAttribute(raw)` → `'Core'|'Elective'|'Foundation Core'|'Capstone'|'-'`. Map (case/space-insensitive): `core→Core`, `elective→Elective`, `foundation core→Foundation Core`, `capstone→Capstone`; **`''`, `null`, `-`, `--`, `NA`, `N/A` → `'-'`**; unknown → return trimmed original and the caller logs a flag.
- `normalizeName(raw)` → for faculty matching: lowercase; strip titles (`prof.`, `prof`, `dr.`, `dr`, `mr.`, `mrs.`, `ms.`, `professor`); replace non-letters with space; collapse spaces; **sort tokens alphabetically** and join with space. (`"Prof. Nehal Shah"` and `"Shah, Nehal"` both → `"nehal shah"`.) Returns `''` for `TBD`/empty.
- `splitJointNames(raw)` → splits on `/`, ` & `, ` and `, `;` into array of trimmed names (used only to warn "multiple instructors in one cell").
- `parseCapacity(raw)` → integer; `"30 - 50"` → **50** (upper bound) with `{approx:true}`; blank → `null`.
- `parseCredits(raw)` → number or `NaN` (never throws).
- `toTitleDept(raw)` → trims only; **no re-casing** (department names are matched case-insensitively elsewhere via `lower(trim())`).

### 5.2 `sectionLetters.js`
- `lettersFor(index)` (0-based): `0→'A' … 25→'Z'`, `26→'AA'`, `27→'BB' … 51→'ZZ'`, `52→'AAA'`… i.e. letter = `A+(index%26)`, repeated `floor(index/26)+1` times.
- `async loadLetterSource(SectionCoding)` → reads `section_coding` ordered by `id`; if it contains ≥ 26 distinct single letters use that list, else `null` (caller uses `lettersFor`).
- `mergeLetters(arr)` → `arr.join('')` (`['M','N','AA','BB']→'MNAABB'`).

### 5.3 `sectionIdBuilder.js`
- `resolveRule(rules, batch, parsedSemester)` → first enabled rule by `priority` where `new RegExp(rule.batch_regex).test(batch)` and `new RegExp(rule.unit_regex).test(parsed.unit||'')`; else `null`.
- `buildSectionId(rule, parsedSemester, letters, {totalSections, singleSectionSuffix='NONE'})`:
  - rule null → `null`; `number_mode==='FROM_SEMESTER'` and `parsed.no==null` → `null`
  - number = `FIXED ? rule.fixed_number : parsed.no`
  - base = `rule.program_prefix + rule.unit_token + number`
  - if `totalSections===1 && singleSectionSuffix==='NONE'` → return `base`; else `base + letters`.
- Shared test vectors → `__fixtures__/section_id_vectors.json` (Rust P3 consumes the **same file**):
```json
{ "letters": [[0,"A"],[25,"Z"],[26,"AA"],[27,"BB"],[51,"ZZ"],[52,"AAA"],[53,"BBB"]],
  "merge":   [[["A","B","C","D"],"ABCD"],[["M","N","AA","BB","CC","DD"],"MNAABBCCDD"]],
  "ids": [
   {"batch":"UGLE2026","semester":"Sem-3","letters":"A","total":9,"expect":"UGSEM3A"},
   {"batch":"UGLE2026","semester":"Sem-3","letters":"A","total":1,"expect":"UGSEM3"},
   {"batch":"UGLE2027/BDES2027","semester":"Term-4","letters":"B","total":3,"expect":"UGTERM4B"},
   {"batch":"UGLE2027/BDES2027","semester":"Term 1","letters":"AA","total":30,"expect":"UGTERM4AA"},
   {"batch":"UGLE2026","semester":"Term 1","letters":"A","total":2,"expect":"UGTERM1A"},
   {"batch":"BDES2026","semester":"Sem-4","letters":"C","total":4,"expect":"UGSEM4C"},
   {"batch":"PGB2027","semester":"Term 2","letters":"A","total":2,"expect":"PGTERM2A"},
   {"batch":"PGC2026","semester":"Term 7","letters":"B","total":2,"expect":"PGTERM7B"},
   {"batch":"PGPEI2027","semester":"Term 3","letters":"B","total":2,"expect":"PGPEIT3B"},
   {"batch":"MSC2027","semester":"Sem-2","letters":"A","total":2,"expect":"MSCSEM2A"},
   {"batch":"PHD2027","semester":"Sem-1","letters":"A","total":2,"expect":"PHDSEM1A"},
   {"batch":"UGLE2027/BDES2027","semester":"Sem-1/2","letters":"A","total":2,"expect":null},
   {"batch":"UGLE2024","semester":"Summer Term","letters":"A","total":2,"expect":null} ] }
```

### 5.4 `capacityResolver.js`
`resolveCapacity({cycle, policies, offering, annexureCapacity, sectionOverride})` → integer. Order: `sectionOverride` → policy where `batch===o.batch && course_code===o.course_code` → policy `course_code` only → policy `area` only (match `lower(trim())`) → `annexureCapacity>0` → `cycle.default_capacity`. Returns `{value, source}` where `source ∈ {'SECTION','POLICY_BATCH_COURSE','POLICY_COURSE','POLICY_AREA','ANNEXURE','CYCLE_DEFAULT'}` (UI shows the source).

### 5.5 `planningConfig.js`
`DEFAULT_CONFIG` (merged into `plan_cycle.config` on create) and `validateConfig(cfg)` (throws `{code:'CONFIG_INVALID'}`):
```js
{
  demand_years: [2,3,4],                      // UG years driven by Major/Minor demand (Q2)
  demand_programs_regex: "^(UGLE|BDES)\\d{4}$",
  single_section_suffix: "NONE",              // or "A"
  allow_tbd_on_submit: true,
  employment_types: ["Regular","Visiting","Adjunct","Academic Specialist"],
  strength_filter: { active_values: ["yes","y","true","1","active"] },   // finalise from discovery (Q7)
  attribute_mixed_rule: "CORE_WINS",          // Q4
  sufficiency_rule: "STRENGTH_MINUS_REQUIRED",// Q1
  copy_forward_year_shift: 1
}
```
Also export `academicYearStart('AY 2027-28') → 2027` and `cohortYearIndex(batch, ayStart)` → `ayStart - batchYear + 1` for batches like `UGLE2026` (→2 in AY 2027-28); for `UGLE2027/BDES2027` → 1; returns `null` if no 4-digit year.

### 5.6 `auditLogger.js`
`logAudit({cycleId, entity, entityId, action, before, after, user})` → inserts `PlanAuditLog` (swallow errors, `console.error` only — never break the request). `user = req.user` (`userId`, `username`). Also `diff(before, after)` returning only changed keys.

---

## 6. Task 4 — Queue & worker scaffolding
- `server/queues/planningQueue.js` — BullMQ `Queue('planning')` using `server/utils/redisClient.js` connection settings **exactly like** `server/queues/certificatesQueue.js` (copy its connection block). Export `addPlanningJob(type, payload, opts)` with defaults `{removeOnComplete:{count:500,age:86400}, removeOnFail:{count:200,age:86400}, attempts:1}`.
- `server/workers/planning/registry.js` — exports a `Map` `handlers`; API `register(type, async (job)=>result)`. **P2, P3, P9 add their handlers in their own files** (`server/workers/planning/demandHandler.js`, `sectioningHandler.js`, `exportHandler.js`) and each file ends with `register('DEMAND_RUN', …)` etc. `registry.js` auto-`require`s every `*Handler.js` in its folder (`fs.readdirSync`).
- `server/workers/planningWorker.js` — BullMQ `Worker('planning', job => handlers.get(job.name)(job))`, `concurrency: 1`; emits `global.io?.emit('planning:job', {jobId, type, state:'completed'|'failed'|'progress', progress, result, error})` on events; logs with `console` like existing workers.
- Env keys (document in `server/.env.example` if present, otherwise in this doc): `PLANNING_RUST_URL=http://127.0.0.1:8088`, `PLANNING_RUST_INTERNAL_KEY=`.

---

## 7. Task 5 — Controllers & routes (cycle domain)

All responses use the envelope `{data, meta?}` / `{message, code}`. All routes: `validateToken`; **write routes also `requireAdmin`** (from `server/middleware/auth.js`). Every write → `logAudit`.

`server/routes/planningCycleRoutes.js` (mounted at `/api/planning`):
| Route | Controller fn | Behaviour |
|---|---|---|
| `GET /cycles` | `listCycles` | all cycles, newest first, with counts: `offerings`, `sections`, `departments_submitted` (join `plan_submission`) |
| `POST /cycles` | `createCycle` | body `{academic_year, annexure_academic_year?, prior_cycle_id?, default_capacity?, min_tail_ratio?, sectioning_strategy?, workload_credits_per_faculty?, config?}`. `annexure_academic_year` defaults to `academic_year`; merge `config` over `DEFAULT_CONFIG`; `validateConfig`. 409 `CYCLE_EXISTS` on duplicate. Auto-create `plan_submission` rows (status OPEN) for **every** `department` that has ≥1 `area`. |
| `GET /cycles/:id` | `getCycle` | cycle + `allowed_transitions` (computed from the machine in OVERVIEW §4.2) |
| `PATCH /cycles/:id` | `updateCycle` | whitelist: `default_capacity, min_tail_ratio, sectioning_strategy, workload_credits_per_faculty, config, annexure_academic_year`. **Rejected with 409 `CYCLE_LOCKED`** when status `LOCKED`. |
| `POST /cycles/:id/transition` | `transitionCycle` | body `{to, reason?}`. Enforce the legal-move table (a constant `TRANSITIONS` in `cycleController.js`). Guards: `→FACULTY_ENTRY` requires **zero** V011/V012 errors (call Rust validate if P3 is deployed, else skip with a warning in response); `→LOCKED` requires all `plan_submission.status='APPROVED'` and `reason` for backwards moves. Sets `locked_at/locked_by`. |
| `GET /cycles/:id/policies` / `PUT /cycles/:id/policies` | `policyController` | PUT is **replace-all** in one transaction: body `{policies:[{batch?,course_code?,area?,capacity?,min_tail_ratio?,notes?}]}`; validate each has ≥1 scope key and capacity in 1..1000; returns the saved list. |
| `GET /section-id-rules` / `PUT /section-id-rules` | `ruleController` | PUT replace-all; validate each `batch_regex`/`unit_regex` compiles (`new RegExp`) else 400 `RULE_REGEX_INVALID`; `FIXED` requires `fixed_number`. |
| `GET /course-owners` (`?q=&department=`, paginated) / `PUT /course-owners/:courseCode` / `POST /course-owners/bulk` | `ownerController` | upsert owners; on write resolve `department_id/school_id/area_id` by `lower(trim(name))` against `department.description`, `school.description`, `area.name`; unresolved → store NULL ids and return `warnings:[…]`. |

Mount order inside the router: literal paths before `/:id` (copy the comment/warning from `annexureStudentCoursesRoutes.js`).

---

## 8. Task 6 — Seeds
- `seedSectionIdRules.js` (idempotent: `DELETE` where `notes LIKE 'seed:%'` then insert) — rows (priority, batch_regex, unit_regex, prefix, token, mode, fixed):
  1. `10, ^UGLE\d{4}/BDES\d{4}$, TERM, UG, TERM, FIXED, 4`
  2. `20, ^(UGLE|BDES)\d{4}$, TERM, UG, TERM, FROM_SEMESTER`
  3. `30, ^(UGLE|BDES)\d{4}$, SEM, UG, SEM, FROM_SEMESTER`
  4. `40, ^PG[BC]\d{4}$, TERM, PG, TERM, FROM_SEMESTER`
  5. `50, ^PGPEI\d{4}$, TERM, PGPEI, T, FROM_SEMESTER`
  6. `60, ^MSC\d{4}$, SEM, MSC, SEM, FROM_SEMESTER`
  7. `70, ^PHD\d{4}$, SEM, PHD, SEM, FROM_SEMESTER`
  All `notes='seed:excel-2027-28'`.
- `seedCourseOwnersFromXlsx.js <path-to-xlsx>`: with `exceljs`, read sheet **`Unique Course 27-28`**, header row 1; for each row with Course Code (col D): `course_code=D, area=K, department=L, school=M`, `source='XLSX'`; upsert; then resolve FK ids as in `ownerController`. Print: rows read (expect **909**), unresolved departments/schools/areas (list them — these are fixes the admin must make before FACULTY_ENTRY).

---

## 9. Task 7 — Capture Major/Minor route in the existing ledger (the ONLY edits to existing allocation code)
1. `server/models/AnnexureStudentCourses.js`: add fields `source_type: {type: DataTypes.TEXT, allowNull:true}` and `annexure_id: {type: DataTypes.INTEGER, allowNull:true}`; add index `{fields:['academic_year','batch','semester','course_code']}`.
2. `server/controllers/annexureStudentCoursesController.js`, inside the `populateQueue.process('populate'…)` `INSERT … SELECT … UNION ALL` statement: change the column list to `(…, department, area, source_type, annexure_id)` and add to the three SELECTs, in order: `…, a.area, 'MAJOR', a.id` / `…, a.area, 'SECONDARY_MAJOR', a.id` / `…, a.area, 'MINOR', a.id`. **Change nothing else** in that file (no refactor, no logging cleanup).
3. Do not backfill history; P2 preflight reports "ledger lacks source_type — re-run populate".

---

## 10. Task 8 — Tests (minimum)
`__tests__/normalizers.test.js` (every example in §5.1), `sectionLetters.test.js`, `sectionIdBuilder.test.js` (iterate `section_id_vectors.json`), `capacityResolver.test.js` (one case per precedence level), `planningConfig.test.js` (`cohortYearIndex('UGLE2026',2027)===2`, `('UGLE2027/BDES2027',2027)===1`, `('PGB2026',2027)===2`).

## 11. Task 9 — `server/app.js` registration block
Add **one contiguous block** after the existing `app.use('/api/foundationcoreplanning', …)` line:
```js
// ===== PLANNING ENGINE (Phase 1 owns this block; others only edit their own route file) =====
require('./models/planning');                       // registers plan_* models before sequelize.sync()
require('./workers/planningWorker');
app.use('/api/planning', require('./routes/planningCycleRoutes'));
app.use('/api/planning', require('./routes/planningPipelineRoutes'));
app.use('/api/planning', require('./routes/planningGridRoutes'));
app.use('/api/planning', require('./routes/planningWorkflowRoutes'));
app.use('/api/planning', require('./routes/planningFacultyRoutes'));
app.use('/api/planning', require('./routes/planningReportRoutes'));
// ===== END PLANNING ENGINE =====
```
The `require('./models/planning')` line must come **before** `await sequelize.sync()` runs (it is inside `startServer`, so top-level placement is fine).

## 12. Acceptance checklist
- [ ] `discovery_report.md` committed; Q5/Q7 decisions written at its top.
- [ ] `001`/`002` SQL idempotent; server boots; `\dt app.plan_*` shows 10 tables.
- [ ] `POST /api/planning/cycles {academic_year:"AY 2027-28"}` → 201, creates one `plan_submission` per department-with-areas.
- [ ] Duplicate create → 409; non-admin write → 403; PATCH on LOCKED → 409.
- [ ] All unit tests pass, including every vector in `section_id_vectors.json`.
- [ ] `seedCourseOwnersFromXlsx` reports 909 rows and lists unresolved names.
- [ ] After a populate run, `annexurestudentcourses.source_type` is non-null on all new rows.
- [ ] No file outside §1 changed (`git diff --stat`).
- [ ] **Publish the contract:** post the §12 API table of OVERVIEW + the final DDL to the team channel; B and C code against it.
