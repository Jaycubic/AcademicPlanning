# PHASE 2 — Demand Engine, Copy-Forward, Excel Baseline Import

**Owner:** Member A  **Needs:** Phase 1 merged  **Feeds:** P3 (sectioning), P9 (parity)
**Read first:** `00_OVERVIEW.md` §3, §5, §6, §7; `PHASE_1_FOUNDATION.md` §3 (DDL) and §5 (services). Existing files: `server/models/AnnexureStudentCourses.js`, `server/models/StudentsMajorMinor.js`, `server/models/Criteria.js`, `server/models/FoundationCorePlanning.js`, `server/controllers/importFoundationCorePlanningController.js` (how they parse sheets), `server/queues/certificatesQueue.js` (done in P1 for planning).

> **Antigravity prompt header:** *Implement Phase 2 exactly as written. Pure functions first (with tests), then SQL services, then worker handlers, then controller/routes. Never TRUNCATE or modify `annexurestudentcourses`/`annexure`/`studentsmajorminor`; planning only READS them.*

---

## 1. Owns
```
server/service/planning/preflightService.js
server/service/planning/demandService.js
server/service/planning/attributeDeriver.js
server/service/planning/ownerResolver.js
server/service/planning/yearShift.js
server/service/planning/copyForwardService.js
server/service/planning/xlsxImportService.js
server/service/planning/facultyLinker.js            (best-effort name→faculty_id; P6 reuses it)
server/workers/planning/demandHandler.js            (registers DEMAND_RUN, COPYFWD_RUN, XLSX_IMPORT)
server/controllers/planning/pipelineController.js   (P2 functions; P3 appends its own)
server/routes/planningPipelineRoutes.js             (top section "P2"; P3 owns the bottom "P3" section)
server/scripts/planning/verifyBaseline.js
server/service/planning/__tests__/{attributeDeriver,ownerResolver,yearShift,xlsxImport,facultyLinker}.test.js
```
Edits: none to existing files. (Multer is already a dependency: `multer ^1.4.5-lts.2`; exceljs `^4.4.0` already present.)

---

## 2. Concepts
- **Demand-driven offerings (Pass A):** UG batches whose cohort year ∈ `config.demand_years` (default 2,3,4) and matching `config.demand_programs_regex`. Demand = `COUNT(DISTINCT student_id)` per `(batch, semester, course_code)` from `app.annexurestudentcourses` for the cycle's AY.
- **Copy-forward offerings (Pass B):** Year-1 combined cohort, all PG/MSC/PHD/PGPEI, and **Foundation Core rows of any batch**. Source = previous cycle (or `foundation_core_planning`, or the imported Excel).
- **Precedence on key collision `(cycle,batch,semester,course_code)`:** `MANUAL` > `DEMAND` > `COPY_FORWARD` > `XLSX`. Lower never overwrites higher; collisions are reported.
- **Re-run safety:** re-running demand updates counts/attributes of existing offerings, never deletes offerings or sections.

---

## 3. Task 1 — Pure helpers (+ tests first)

### 3.1 `attributeDeriver.js`
`deriveAttributes(rows)` — `rows = [{source_type, attribute}]` for one offering → `{major_attribute, minor_attribute, mixed}`.
- `major` set = attributes (via `normalizeAttribute`) of rows with `source_type IN ('MAJOR','SECONDARY_MAJOR')`; `minor` set = rows `'MINOR'`.
- `collapse(set)`: empty → `'-'`; apply **CORE_WINS** priority `Core > Capstone > Elective > Foundation Core > '-'`; `mixed=true` when set has >1 distinct non-`'-'` value.
- Tests: `[]→'-'`; `['Core','Elective']→'Core', mixed`; `['Elective']→'Elective'`; `['core ']→'Core'`; `['NA']→'-'`.

### 3.2 `yearShift.js`
- `shiftBatchYears(batch, delta)` → adds `delta` to **every** 4-digit run: `('UGLE2026/BDES2026',+1)→'UGLE2027/BDES2027'`, `('PGB2026',-1)→'PGB2025'`, `('MSC2027',-1)→'MSC2026'`; no 4-digit run → returns input unchanged.
- `shiftAcademicYear('AY 2027-28',-1)→'AY 2026-27'` (handles `2027-28` without `AY ` prefix; century roll `2099-00`→`2100-01` not required but must not crash).
- `isDemandDrivenBatch(batch, cycle)` → `regex.test(batch)` **and** `cohortYearIndex(batch, academicYearStart(cycle.academic_year))` ∈ `config.demand_years`.
  Expected for AY 2027-28: `UGLE2026`✔(2) `BDES2026`✔ `UGLE2025`✔(3) `UGLE2024`✔(4) `BDES2025`✔ `BDES2024`✔; `UGLE2027/BDES2027`✘(1) `PGB2026`✘ `MSC2026`✘.

### 3.3 `ownerResolver.js`
`resolveOwner({courseCode, ownersMap, priorOfferingsMap, annexureHint, lookups})` returns `{area, department, school, department_id, school_id, source, unresolved}`. Chain:
1. `ownersMap.get(courseCode)` (from `plan_course_owner`) → source `'OWNER_TABLE'`
2. `priorOfferingsMap.get(courseCode)` (latest prior-cycle offering) → `'PRIOR_PLAN'`
3. `annexureHint {department, area}` (mode of `annexure.department/area` for the offering) → look up school via `department.school_id` → `'ANNEXURE'` (**weak**: `annexure.area` is the *major's* area, not necessarily the teaching area)
4. else `unresolved:true`.
`lookups` = `{deptByName: Map(lower(trim(description))→{id,school_id}), schoolByName, areaByName}` loaded once per run.

### 3.4 `facultyLinker.js`
`buildFacultyIndex()` → loads `app.faculty` (`id, name, department_id, active, regular_visiting`) once; builds `Map(normalizeName(name) → [faculty…])`; loads `plan_faculty_alias` into `Map(alias_norm → faculty_id)`.
`link(rawName, {departmentId})` → `{faculty_id|null, is_tbd, confidence:'ALIAS'|'EXACT'|'EXACT_DEPT'|'AMBIGUOUS'|'NONE'}`:
- `TBD`/empty → `{is_tbd:true}`; alias hit → ALIAS; exactly 1 normalized match → EXACT; >1 and exactly 1 in `departmentId` → EXACT_DEPT; >1 otherwise → AMBIGUOUS (null id); 0 → NONE.
Tests: titles stripped; token order independent; `"Prof. Purvi & Prof. Subhadra"` → NONE (joint names are never linked).

---

## 4. Task 2 — Preflight (`preflightService.js`)
`runPreflight(cycle)` → returns
```json
{ "ok": true,
  "blockers": [ {"code":"LEDGER_EMPTY","message":"…"} ],
  "warnings": [ {"code":"MAJOR_NAME_UNMATCHED","message":"…","items":["…"]} ],
  "eligible_batches": [ {"batch":"UGLE2026","year_index":2,"students":812,"with_major":790,"without_major":22,"ledger_students":788,"ledger_rows":12044} ],
  "criteria_enabled": true,
  "ledger": {"rows": 120441, "with_source_type_pct": 100},
  "annexure_rows": 5120 }
```
All SQL via `sequelize.query(…, {type: QueryTypes.SELECT, replacements})` (parameterised). Checks (code → severity):
| Code | Query / rule | Sev |
|---|---|---|
| `LEDGER_EMPTY` | `SELECT COUNT(*) FROM app.annexurestudentcourses WHERE academic_year = :ay` = 0 → message *"Enable `AY` in Criteria and run Populate (annexureStudentCourses) first."* | BLOCKER |
| `LEDGER_NO_SOURCE_TYPE` | rows for AY with `source_type IS NULL` > 0 → *"Re-run populate (Phase 1 Task 7 columns)."* | BLOCKER |
| `CRITERIA_DISABLED` | `SELECT enabled FROM app.criteria WHERE academic_year = :ay` false/missing | WARN (ledger exists anyway) |
| `NO_ANNEXURE_RULES` | `COUNT(*) FROM app.annexure WHERE academic_year=:ay` = 0 | BLOCKER |
| `BATCH_NO_LEDGER` | eligible batch (from `studentsmajorminor`) with 0 ledger rows | WARN |
| `STUDENTS_WITHOUT_MAJOR` | per batch count of `TRIM(COALESCE(major,''))=''` | WARN (list counts) |
| `MAJOR_NAME_UNMATCHED` | distinct `UPPER(TRIM(major|secondary_major|minor))` per batch that matches **no** `UPPER(TRIM(annexure.area))` for `(batch, ay)` → these students silently get no courses | WARN, list top 50 |
| `OWNER_TABLE_EMPTY` | `COUNT(*) FROM app.plan_course_owner`=0 | WARN |
`ok = blockers.length === 0`. Eligible batches = distinct `studentsmajorminor.batch` filtered by `isDemandDrivenBatch`.

---

## 5. Task 3 — Demand run (`demandService.js`)
`runDemand(cycleId, {user, onProgress})`:

1. **Guard:** cycle status must be `DRAFT|DEMAND_READY|SECTIONED` else throw `{code:'CYCLE_STATE', http:409}`. Run preflight; if blockers → throw `{code:'PREFLIGHT_FAILED', details}`.
2. **Aggregate** (one query, parameterised; `:batches` = eligible batch list, `:ay` = `cycle.annexure_academic_year`):
```sql
SELECT s.batch, s.semester, s.course_code,
       MAX(s.course_title) AS course_title,
       MAX(s.credits)      AS credits_text,
       COUNT(DISTINCT s.student_id)                                           AS demand,
       COUNT(DISTINCT s.student_id) FILTER (WHERE s.source_type='MAJOR')           AS major_demand,
       COUNT(DISTINCT s.student_id) FILTER (WHERE s.source_type='SECONDARY_MAJOR') AS secondary_major_demand,
       COUNT(DISTINCT s.student_id) FILTER (WHERE s.source_type='MINOR')           AS minor_demand,
       mode() WITHIN GROUP (ORDER BY a.capacity) FILTER (WHERE a.capacity > 0)     AS annexure_capacity,
       COUNT(DISTINCT a.capacity) FILTER (WHERE a.capacity > 0)                    AS capacity_variants,
       mode() WITHIN GROUP (ORDER BY a.sessions)   AS sessions,
       mode() WITHIN GROUP (ORDER BY a.department) AS ann_department,
       mode() WITHIN GROUP (ORDER BY a.area)       AS ann_area,
       json_agg(DISTINCT jsonb_build_object('t', s.source_type, 'a', s.attribute)) AS attr_pairs,
       MIN(a.id) AS annexure_id
FROM app.annexurestudentcourses s
LEFT JOIN app.annexure a ON a.id = s.annexure_id
WHERE s.academic_year = :ay AND s.batch IN (:batches)
GROUP BY s.batch, s.semester, s.course_code;
```
3. **Per row (JS):** `normalizeSemester` → `semester` (canonical label), `semester_unit`, `semester_no`; `parseCredits(credits_text)` (NaN → flag `credits_nonnumeric`, skip insert, add to warnings); `deriveAttributes(attr_pairs)`; `ownerResolver`; capacity: store `flags.annexure_capacity = annexure_capacity||null`, `flags.capacity_conflict = capacity_variants>1`.
4. **Upsert** in batches of 500 in one transaction: `INSERT … ON CONFLICT (cycle_id,batch,semester,course_code) DO UPDATE SET` demand fields, `course_title`, `credits`, `major_attribute`, `minor_attribute`, `sessions`, `semester_unit/no`, `flags = plan_offering.flags || EXCLUDED.flags`, `updated_at=now()`; owner columns **only when** `plan_offering.flags->>'owner_locked' IS DISTINCT FROM 'true'`; **`source` is never changed on update** (so `MANUAL` stays `MANUAL`; first insert sets `'DEMAND'`).
5. **Zero-demand sweep:** offerings of this cycle with `source='DEMAND'` not in the aggregate result → `demand_count=0, flags.no_demand=true` (never deleted).
6. **Needs-resection marker:** for every offering whose `demand_count` changed and which already has active sections → `flags.needs_resection=true` (P3/P4 surface it).
7. **Cycle:** if status `DRAFT` → `DEMAND_READY`. Save `config.runs.demand = {at, by, offerings, inserted, updated, zero_demand, warnings_count}`.
8. **Return** `{inserted, updated, zero_demand, by_batch:{UGLE2026:{offerings, demand_total}}, warnings:{owner_unresolved:[…], attribute_mixed:[…], capacity_conflict:[…], credits_nonnumeric:[…]}}`.
9. `logAudit({entity:'CYCLE', action:'DEMAND_RUN', after: summary})`.

Edge rules: `demand=0` rows can't occur from the GROUP BY; PG `semester` strings in the ledger are the Annexure labels (normalise only for parsing — **store the canonical label**, e.g. `Term 4`).

---

## 6. Task 4 — Copy-forward (`copyForwardService.js`)
`runCopyForward(cycleId, opts, {user, onProgress})`, `opts`:
```json
{ "source": "PRIOR_CYCLE" | "FOUNDATION_CORE_PLANNING",
  "source_cycle_id": 12,                  // for PRIOR_CYCLE; default = cycle.prior_cycle_id
  "source_academic_year": "AY 2026-27",   // for FOUNDATION_CORE_PLANNING
  "faculty": "REGULAR_ONLY",              // NONE | REGULAR_ONLY | ALL  (default REGULAR_ONLY)
  "batches": null }                       // optional whitelist of TARGET batches
```
Algorithm:
1. Load source offerings+sections (`PRIOR_CYCLE`: `plan_offering` joined `plan_section` where `status='ACTIVE'`; `FOUNDATION_CORE_PLANNING`: `SELECT * FROM app.foundation_core_planning WHERE academic_year=:sourceAY`, grouped by `(batch, semester, course_code)`; `major→major_attribute`, `minor→minor_attribute`, `capacity`, `section_id`, `faculty_name`, `regular_visiting`, `department`, `area`, `school`; `credits` via `parseCredits`).
2. For each source offering: `targetBatch = shiftBatchYears(batch, +config.copy_forward_year_shift)`.
3. **Skip** (count in `skipped`) if `isDemandDrivenBatch(targetBatch)` **and not** `isFoundation(row)` where `isFoundation = lower(trim(area))==='foundation core' || major_attribute==='Foundation Core'`. (Demand owns those batches; foundation rows are the exception.)
4. Collision with an existing target offering of higher precedence → skip + `collisions.push(key)`.
5. Upsert target offering: copy title, credits, area/department/school (+ resolved ids via `ownerResolver` chain step 1 first — the owner table wins over the source row), attributes, `sessions`; `demand_count=0`; `source='COPY_FORWARD'`; `flags={copied_from_offering_id, source_cycle_id|source_ay}`.
6. Sections: if target offering already has any `locked=true` or `source='MANUAL'` section → **leave sections alone** (report). Else delete its `COPY_FORWARD` sections and recreate from source in `seq` order: `capacity`, `section_letters` / `section_id` recomputed via `resolveRule`+`buildSectionId` (using `totalSections` = number of source sections; if rule gives `null` keep `section_id=NULL`), `enrolled=0`, `remark=NULL` (**remarks are last year's; never copied**), `source='COPY_FORWARD'`.
7. Faculty per `opts.faculty`: `NONE` → no rows; `REGULAR_ONLY` → copy PF/SF rows whose `employment_type` is `Regular` (case-insens.) → `faculty_name_raw`, `employment_type`, `credits`, link via `facultyLinker`; if linked faculty has `active` falsy → still copy but add warning `COPIED_INACTIVE_FACULTY`; `ALL` → everything (TBD rows copied as `is_tbd`).
8. Cycle status unchanged. Save `config.runs.copy_forward`. Return `{offerings_created, offerings_updated, sections_created, skipped, collisions:[…], warnings:[…]}`.

---

## 7. Task 5 — Excel import (`xlsxImportService.js`) — baseline & prior-year seed
`importPlanWorkbook({filePath, academicYear, asBaseline, annexureAcademicYear, user})`:
1. `exceljs` `Workbook.xlsx.readFile`. Find the sheet whose cell A1 === `Academic Year` and B1 === `Batch` (default name `Academic Planning AY 2027-28`). Cell value helper: `v = cell.value; if (v && typeof v==='object' && 'result' in v) v = v.result; if (v && v.richText) v = v.richText.map(t=>t.text).join('')`.
2. Create/reuse the cycle (`academic_year` given; if `asBaseline` → `is_baseline=true`, **status `LOCKED`** at the end so nobody edits the golden copy; name it e.g. `AY 2027-28 (XLSX BASELINE)` — academic_year must stay unique, so use the suffix). Real cycles must **not** reuse the baseline row.
3. Rows 2..N with non-empty `Course Code`(D). Column map per OVERVIEW §3.1. Per row:
   - `semester` via `normalizeSemester` (store canonical label) ; `credits` `parseCredits`; `capacity` `parseCapacity` (record `approx` flag in section remark prefix? **No** — put in `offering.flags.capacity_approx_rows`).
   - Offering key `(batch, semester, course_code)`; first row sets owner/attributes; each row → one `plan_section` (**1 row = 1 section, always**, even if `Section ID` empty → `section_id=NULL`).
   - Section letters: `m = /(SEM|TERM|T)\d+([A-Z]*)$/.exec(sectionId)`; `letters = m?.[2] || null`; `tokens = letters ? letters.match(/([A-Z])\1*/g) : []`; `is_merged = tokens.length >= 2`; `merged_letters = is_merged ? tokens : null`. If a token is a lone letter run that is not the first and sequence looks like a typo (e.g. `TBB`) set `offering.flags.suspicious_ids=[…]` — don't "fix".
   - Section attributes: `normalizeAttribute(I/J)`; offering gets the first row's; a section stores overrides only when different from the offering's.
   - Faculty: PRIMARY from N/O/P, SECONDARY from Q/R/S (only when name non-empty). `TBD`→`is_tbd=true, faculty_name_raw='TBD'`. `employment_type` normalised to one of `config.employment_types` (unknown → keep trimmed + `flags.unknown_employment`). `facultyLinker.link` best-effort. Credits numeric.
   - `remark` T → `plan_section.remark`.
   - Owner: K/L/M + resolved ids; and **first occurrence** of each course code upserts `plan_course_owner(source='XLSX')` if absent.
   - `source='XLSX'` on offering and section; `locked=false`.
4. Single transaction; bulk inserts of 500. Return counts + lists: `rows_read`, `offerings`, `sections`, `rows_without_section_id`, `blank_capacity`, `unresolved_owner`, `unlinked_faculty_distinct`.
5. Route accepts `multipart/form-data` (`multer` memory/disk storage under `os.tmpdir()`, 10 MB limit, only `.xlsx`).

**Acceptance via `server/scripts/planning/verifyBaseline.js <xlsx>`** → prints PASS/FAIL for: sections `1799`; `SUM(offering.credits × sections)` `4537`; distinct course codes `909`; per-school and per-department rows/credits equal OVERVIEW §9; rows without section id `107`; distinct PF names (`faculty_name_raw` of PRIMARY) `318`.

---

## 8. Task 6 — Worker handlers & controller
`server/workers/planning/demandHandler.js`:
```js
const { register } = require('./registry');
register('DEMAND_RUN',  async job => runDemand(job.data.cycleId,  {user: job.data.user, onProgress: p => job.updateProgress(p)}));
register('COPYFWD_RUN', async job => runCopyForward(job.data.cycleId, job.data.opts, {user: job.data.user, onProgress: p => job.updateProgress(p)}));
register('XLSX_IMPORT', async job => importPlanWorkbook({...job.data, user: job.data.user}));
```
`pipelineController.js` (P2 section) — all admin-only, all return `202 {data:{jobId}}` except preflight (sync):
| Route (in `planningPipelineRoutes.js`) | Fn | Notes |
|---|---|---|
| `POST /cycles/:id/demand/preflight` | `preflight` | sync; returns preflight JSON |
| `POST /cycles/:id/demand/run` | `enqueueDemand` | `addPlanningJob('DEMAND_RUN', {cycleId, user:{userId,username}})` |
| `POST /cycles/:id/copy-forward/run` | `enqueueCopyForward` | validates `opts` shape (400 `BAD_OPTS`) |
| `POST /import/xlsx` | `enqueueXlsxImport` | multer; body `{academic_year, as_baseline, annexure_academic_year?}`; passes the temp file path |
| `GET /jobs/:jobId` | `getJob` | `{id,type,state,progress,result,failedReason}` from BullMQ `queue.getJob` (404 `JOB_NOT_FOUND`) |

Leave this marker at the bottom of `planningPipelineRoutes.js` for Phase 3: `// ===== P3 ROUTES BELOW (Member A, Phase 3) =====`.

---

## 9. Tests
- Unit: all of §3 (≥ 25 assertions).
- `xlsxImport.test.js`: build a tiny 6-row workbook in memory with `exceljs` containing: a merged-letters ID (`UGTERM4MNAABB`), a bare ID, an empty ID, `'30 - 50'` capacity, `TBD` PF, a PF+SF split `2+1` — assert resulting section/faculty rows.
- Integration (manual, documented in PR): run import of the real workbook on a scratch DB → `verifyBaseline.js` all PASS.
- Demand SQL: seed 3 students (one with the same course via Major **and** Minor) → demand counts it once; `major_demand=1, minor_demand=1`.

## 10. Acceptance checklist
- [ ] Preflight on a DB with an empty ledger returns `LEDGER_EMPTY`; after populate, `ok:true`.
- [ ] Demand run is idempotent (second run: `inserted=0`).
- [ ] A student with Major+Minor route to the same course counted once.
- [ ] `source` never downgraded; `owner_locked` respected.
- [ ] Copy-forward from baseline into a new cycle reproduces first-year/PG/foundation rows, no remarks, only Regular faculty.
- [ ] `verifyBaseline.js` PASS on every golden number.
- [ ] Workbook import never writes outside `plan_*`.
