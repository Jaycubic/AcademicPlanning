# PHASE 6 — Faculty Assignment & Feedback Integration  *(backend)*

**Owner:** Member B  **Needs:** P1, P4, P5 merged (gate + scope)  **Feeds:** P8 (Faculty Assignment UI), P9 (load/sufficiency)
**Read first:** `00_OVERVIEW.md` §3.1–3.2, §7 (V005–V009), §13; `PHASE_2_…` §3.4 (`facultyLinker`, `normalizeName`); `PHASE_4_…` §2.2 (grid row shape), §3 (mutation contract); `PHASE_5_…` §3 (permission matrix). Existing: `server/models/EndTermSemFacultyFeedback.js` (**name-keyed**: `primary_/secondary_/third_/fourth_faculty_full_name`, `*_endterm_instructor_average`, `*_endterm_course_average`, `*_endterm_response_count`, `*_instructor_weighted_average`, `term`, `course_offering` TEXT, `credits`, `booked_places`), `server/models/Faculty.js`, `server/controllers/endTermFeedbackDashboardController.js` (how averages are already read), `server/queues`/`workers` pattern from P1.

> **Antigravity prompt header:** *There is no foreign key between feedback and faculty — only names. Everything below is built on `normalizeName` (P1 §5.1). Never expose individual student comments (`comments`) from this phase. Feedback is read-only here.*

---

## 1. Owns / Edits
**Create**
```
server/db/planning/004_feedback_index.sql
server/models/planning/PlanFeedbackIndex.js              (+ register in models/planning/index.js — 2 lines)
server/service/planning/feedbackIndex.js                 (build / refresh / query)
server/service/planning/feedbackSummary.js
server/service/planning/facultyAssign.js                 (pure rules + tx writer)
server/service/planning/facultyLoad.js
server/service/planning/sectionFindings.js               (V005–V009 for ONE section; also used by P8 live chips)
server/workers/planning/feedbackIndexHandler.js          (registers FEEDBACK_INDEX_REFRESH)
server/controllers/planning/facultyController.js
server/routes/planningFacultyRoutes.js                   (fill P1 stub; first line router.use(attachScope))
server/service/planning/__tests__/{facultyAssign,feedbackSummary,sectionFindings,facultyLoad,feedbackIndex}.test.js
```
**Edit:** `server/service/planning/planningConfig.js` (add `feedback_scale_max: 5`, `feedback_bands: {good: 0.8, ok: 0.7}` (ratios of scale max), `feedback_terms_default: 6`) and its `validateConfig`.

## 2. Feedback index (`004_feedback_index.sql`, model `PlanFeedbackIndex`)
Why: the source table has 4 faculty "slots" per row and names only; querying it directly per keystroke is slow and un-normalised. We **unpivot once** into a small indexed table.
```sql
CREATE TABLE IF NOT EXISTS app.plan_feedback_index (
  id BIGSERIAL PRIMARY KEY,
  faculty_norm TEXT NOT NULL,                -- normalizeName(raw)
  faculty_name_raw TEXT NOT NULL,
  slot TEXT NOT NULL CHECK (slot IN ('PRIMARY','SECONDARY','THIRD','FOURTH')),
  term TEXT NOT NULL, term_sort INTEGER NOT NULL,
  course_offering TEXT NOT NULL, course_code TEXT,
  instructor_avg DOUBLE PRECISION, course_avg DOUBLE PRECISION,
  responses INTEGER, weighted_avg DOUBLE PRECISION, credits INTEGER,
  source_row_id INTEGER NOT NULL, built_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_pfi_norm_term ON app.plan_feedback_index (faculty_norm, term_sort DESC);
CREATE INDEX IF NOT EXISTS ix_pfi_course ON app.plan_feedback_index (course_code, faculty_norm);
```
`feedbackIndex.rebuild()` (transaction): stream `end_term_sem_faculty_feedback` in pages of 2,000 (`id` keyset), for each of the 4 slots with a non-empty name & **not** TBD, push a row. JS helpers (exported, unit-tested):
- `termSortKey(term)` → integer for chronological order: extract first 4-digit year `Y` and a term/sem number `N` (`/(?:term|sem(?:ester)?)\s*[-_]?\s*(\d+)/i`) → `Y*10 + N`; fallback `Y*10`; no year → `0`. **Validate against the real `DISTINCT term` list in the Phase-1 discovery report (#7) and adjust the regex if the strings differ.**
- `courseCodeFromOffering(s)` → first match of `/\b([A-Z]{2,5})\s?(\d{3})\b/` → `ABCD123`; else `null`. **Validate against the 15 sample `course_offering` strings from discovery (#7).**
`rebuild` = `DELETE` + bulk insert (500/chunk); returns `{rows, faculty_distinct, terms}`; sets `built_at`. Worker handler `FEEDBACK_INDEX_REFRESH`. Endpoint `POST /faculty/feedback-index/refresh` (admin) → 202 job. **Staleness:** any read endpoint that finds the index empty or `max(built_at) < now() - 24h` enqueues a refresh (once per 10 min, in-memory flag) and returns `meta.feedback_stale:true`.

## 3. Feedback summary (`feedbackSummary.js`)
`summarize(rows, cfg)` (pure) where `rows` = index rows for one faculty:
- `overall.avg` = `Σ(instructor_avg × responses) / Σ responses` over rows with both > 0 (fallback unweighted mean when all responses null); `overall.responses`, `overall.terms` (distinct term count), `overall.courses` (distinct course_code).
- `latest` = the term with highest `term_sort`: `{term, avg (response-weighted within term), responses}`.
- `trend` = compare `latest.avg` with the previous term's avg: `> +0.10` `UP`, `< −0.10` `DOWN`, else `FLAT`; `null` if <2 terms.
- `band` = ratio `overall.avg / cfg.feedback_scale_max` → `GOOD (≥ good)`, `OK (≥ ok)`, `LOW`, `null` if no data.
- `terms[]` newest first (limit `terms` param, default 6): `{term, avg, responses, courses:[{course_offering, course_code, role: slot, instructor_avg, course_avg, responses}]}`.
- `by_course[]` aggregated by `course_code`: `{course_code, terms, avg, responses}` sorted by responses desc.
Empty → `{overall:null, latest:null, trend:null, band:null, terms:[], by_course:[]}` (**never 404**: "no feedback yet" is a normal state — new/visiting faculty).

## 4. Endpoints (`planningFacultyRoutes.js`, `validateToken` + `attachScope`, envelope responses)

### 4.1 `GET /faculty/search`
Params: `q` (≥2 chars, ILIKE on `name` and exact/prefix on `employee_id`), `scope=dept|all` (default `dept`: restrict to the caller's departments; admins → all; **HOD may pass `all`** to find visiting faculty from other departments), `department_id?`, `cycle_id?`, `include_inactive=false`, `limit` (≤ 30, default 15).
Active filter via `isActiveToken(faculty.active)`. Ranking: (1) name starts with q, (2) same department as `department_id` param, (3) alphabetical. Row:
```json
{ "id":123,"employee_id":"1594","name":"Jaslene Bawa","designation":"Associate Professor","department_id":7,"department":"Finance",
  "area":"Finance","employment_type":"Regular","active":true,"linked_alias":false,
  "workload":12,"planned_load":8,"over":false,
  "feedback":{"band":"GOOD","overall_avg":4.4,"latest_avg":4.5,"latest_term":"2025-26 Term 2","responses":212,"terms":6,"trend":"UP"} }
```
`planned_load` only when `cycle_id` given (`facultyLoad.plannedLoad`). Feedback for the whole result page is fetched in **one** query (`faculty_norm = ANY(:norms)` including each faculty's confirmed aliases) and summarised per faculty with the light version (`latest`, `overall`, `band`, `trend`; no `terms[]`). Gate `FEEDBACK_READ`.

### 4.2 `GET /faculty/:id/feedback-summary?terms=6`
Full `summarize()` for that faculty (name + aliases). Includes `faculty:{id,name,department,designation,employment_type}`. Gate `FEEDBACK_READ`. **No student comments, no per-question scores.**

### 4.3 `GET /faculty/:id/load?cycle_id=`
`{faculty_id, name, workload, planned, over, rows:[{section_pk, section_id, batch, semester, course_code, course_title, credits, role}]}` (active sections only; both PRIMARY and SECONDARY credits count). `workload = faculty.workload ?? cycle.workload_credits_per_faculty`. Gate `GRID_READ` (cycle-level, any planner).

### 4.4 `GET /courses/:courseCode/faculty-history?cycle_id=`
Helps HODs pick: union of (a) faculty who taught this course per the feedback index (grouped by `faculty_norm`: `{terms, last_term, avg, responses}`) and (b) assignments of this course code in `cycle.prior_cycle_id` (`{times_assigned, last_type}`); matched to `faculty` via normalised name/alias; only returns people who exist in `faculty` **or** (unlinked) as `name_only:true`. Sorted: has feedback avg desc, then `terms` desc. Limit 15. Gate `FEEDBACK_READ`.

### 4.5 `PUT /sections/:pk/faculty` — the main write
Body (all keys optional; **omitted = unchanged**, `null` = remove):
```json
{ "primary":   { "faculty_id": 123, "name_raw": null, "is_tbd": false, "is_new": false, "employment_type": "Regular", "credits": 2 },
  "secondary": { "faculty_id": 456, "credits": 1 },
  "remark": "Tue-Thu", "expected_updated_at": "2026-10-05T10:11:12Z" }
```
Rules (`facultyAssign.js`, pure `planAssignment(current, body, ctx)` → `{ops, errors, warnings}` + tx writer):
1. Gate `FACULTY_EDIT` for the offering's department (`REMARK_EDIT` if `remark` present); `STALE` check against `plan_section.updated_at`; `SELECT … FOR UPDATE` the section.
2. **Resolving a person**, in order: `is_tbd:true` → `name_raw='TBD'`, `faculty_id=null`; `faculty_id` → load `faculty` (400 `FACULTY_NOT_FOUND`; inactive → warning `INACTIVE_FACULTY`), `name_raw = faculty.name`, `employment_type` default from `faculty.regular_visiting` normalised to one of `config.employment_types` (Regular/Visiting/Adjunct/Academic Specialist; unknown → keep provided, else NULL); `name_raw` only → `facultyLinker.link` (confident: `ALIAS/EXACT/EXACT_DEPT` → link; else `faculty_id=null` + warning `UNLINKED_NAME`; `AMBIGUOUS` → warning `AMBIGUOUS_NAME`).
3. `is_new:true` allowed only with `name_raw` (a "new visiting faculty" not yet in `faculty`).
4. **Credits** (course credits `C`, multiples of 0.5): no secondary → PF default `C`; secondary present → exactly one of the two may be omitted and is derived (`C − other`); both omitted → 400 `CREDITS_REQUIRED`; any value `<0`, `>C`, or not a multiple of 0.5 → 400 `VALIDATION`.
5. Same person as PRIMARY and SECONDARY (same `faculty_id`, or equal `normalizeName`) → 400 `SAME_FACULTY`. Secondary without a real primary (missing or TBD) → 422 `SF_REQUIRES_PF` (matches V007).
6. `employment_type` must be in `config.employment_types` else 400 `VALIDATION`.
7. Removing PRIMARY while SECONDARY exists → 422 `SF_REQUIRES_PF` unless the same body also removes SECONDARY.
8. After write: touch `plan_section.updated_at`; audit `entity:'SECTION', action:'FACULTY_SET'`; return `{data:<fresh P4 §2.2 row>, findings: sectionFindings(row,cfg), load_warnings:[{faculty_id,name,planned,workload}] (V009), warnings:[…]}`.
`sectionFindings(row,cfg)` (pure): V005 (when PF present and `pf+sf ≠ credits`), V006 (PF missing/TBD → WARN, ERROR if `!allow_tbd_on_submit`), V007, V008 (named person without `employment_type`). Same rule IDs/messages as the Rust validator (P3 §5) — keep text identical; add a shared JSON of titles `server/service/planning/ruleTitles.json` used by both Node and the UI doc.

### 4.6 `POST /sections/bulk-assign`
Body `{section_pks:[≤200], primary?:{…}, secondary?:{…}|null, remark?, mode:'FILL_EMPTY'|'OVERWRITE'}` (default `FILL_EMPTY`: sections that already have a PRIMARY are skipped with reason `ALREADY_ASSIGNED`). All sections must be in the **same cycle** and in the caller's scope (out-of-scope pks → skipped `OUT_OF_SCOPE`, never an error that leaks existence). Each section processed with the §4.5 rules inside its own **savepoint**; response `{data:{updated:n, skipped:[{section_pk,reason}], load_warnings:[…]}}`. Credits: PRIMARY default `C` per section; a fixed `secondary.credits` ≥ `C` is skipped with `SF_CREDITS_TOO_LARGE`.

### 4.7 `POST /faculty/feedback-bulk` — avoids N+1 in grids
Body `{faculty_ids:[≤150]}` → `{data:{ "123": {band, overall_avg, latest_avg, latest_term, responses, terms, trend}, "456": null }}` (`null` = no feedback). One index query (`faculty_norm = ANY(...)` incl. aliases), light `summarize`. Gate `FEEDBACK_READ`. The Planning Grid / Faculty Assignment / Dean Review pages call this once per loaded page with the distinct `pf.faculty_id`/`sf.faculty_id` values.

### 4.8 Aliases & unlinked names
- `GET /faculty/unlinked?cycle_id=&q=&limit=50` (scoped): distinct `faculty_name_raw` where `faculty_id IS NULL AND NOT is_tbd` → `{name_raw, norm, sections:n, courses:[≤5 codes], joint:bool (contains '/', ' & ', ' and ', ';'), suggestions:[{faculty_id,name,department,score}≤3]}`. Suggestions: token-set Jaccard on `normalizeName` tokens ≥ 0.5 (no extension needed). `joint:true` rows carry `advice:"Split into Primary and Secondary"` and **no suggestions**.
- `POST /faculty/aliases` `{raw, faculty_id, apply_to_cycle_id?}` (planner; non-admin limited to rows in own scope): upsert `plan_faculty_alias(alias_norm=normalizeName(raw))` (409 `ALIAS_EXISTS` if it points elsewhere); with `apply_to_cycle_id` relink all unlinked PRIMARY/SECONDARY rows whose normalised name matches → `{relinked:n}`; refresh nothing else (index uses aliases at read time).
- `GET /faculty/aliases?faculty_id=` · `DELETE /faculty/aliases/:id` (admin).

## 5. `facultyLoad.js`
`plannedLoad(cycleId, facultyIds[])` → `Map(faculty_id → planned)` via one grouped SQL over `plan_section_faculty` joined to active sections (`SUM(credits)`; role-agnostic). `loadRows(cycleId, facultyId)` for §4.3. V009 = `planned > workload` (workload default from cycle).

## 6. Tests
- `facultyAssign` (table-driven ≥ 25 cases): TBD; faculty_id default employment; name only exact/ambiguous/none; SF derive/validate (`C=3: PF 2 + SF omitted → 1`; `PF omitted, SF 1 → 2`; `0.25` rejected); same person; SF without PF; remove PF with SF; `is_new`.
- `feedbackIndex`: `termSortKey` ordering (`2024-25 Term 1 < 2024-25 Term 2 < 2025-26 Term 1`), `courseCodeFromOffering` on all sample strings you pasted from discovery; rebuild skips TBD/empty and unpivots 4 slots.
- `feedbackSummary`: weighting, trend thresholds, band edges, empty input.
- Integration: HOD assigns PF to own department section ✔, other department ✗ 403, after `submit` ✗ 409 `SUBMISSION_STATE`.

## 7. Acceptance checklist
- [ ] `FEEDBACK_INDEX_REFRESH` builds from real data; `search?q=baw` returns feedback chips in **one** extra query (check SQL log).
- [ ] A name typed as `Prof. Nehal Shah` links to the same faculty as `Nehal Shah`; joint names never auto-link.
- [ ] PF 2 + SF 1 on a 3-credit course saves clean; PF 2 + SF 0 saves with `V005` finding; submit (P5) blocks until fixed.
- [ ] Over-load shows in `load_warnings` (V009) but never blocks.
- [ ] No endpoint returns student comments; non-planners get 403; HOD default `scope=dept`.
- [ ] Response shapes exactly as documented (P8 codes against them).
