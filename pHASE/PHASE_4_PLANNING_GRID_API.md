# PHASE 4 — Planning Grid API (offerings & sections CRUD, capacity, re-split, merge, history)

**Owner:** Member B  **Needs:** Phase 1 merged (mock data until P2/P3 land)  **Feeds:** P7, P8, P9
**Read first:** `00_OVERVIEW.md` §3.1, §5, §7, §8; `PHASE_1_FOUNDATION.md` §3.1 (DDL), §5 (services); `PHASE_3_RUST_SECTIONING_ENGINE.md` §3.1 (algorithm) and §6 (`/v1/sectioning/plan`). Existing files for style only: `server/controllers/foundationCorePlanningController.js` (list/filter/paginate/getUnique), `server/utils/annexureStudentCoursesQueryBuilder.js` (parameterised filter builder), `server/routes/annexureStudentCoursesRoutes.js` (route ordering comment).

> **Antigravity prompt header:** *Implement the Planning Grid API. Use raw parameterised SQL for list endpoints (like annexureStudentCoursesStudentsController) and Sequelize transactions for mutations. Every mutation: validate → lock row (`FOR UPDATE`) → mutate → audit → respond with the fresh row. Never build SQL by string-concatenating user input; sort/filter columns come from whitelists.*

---

## 1. Owns
```
server/routes/planningGridRoutes.js                      (fill the P1 stub)
server/controllers/planning/gridController.js            (list/read endpoints)
server/controllers/planning/sectionController.js         (section mutations)
server/controllers/planning/offeringController.js        (offering mutations)
server/service/planning/gridQueryBuilder.js
server/service/planning/sectionOps.js                    (pure + tx helpers: recomputeIds, merge, unmerge, add, cancel, reletter)
server/service/planning/permissionGate.js                (INITIAL admin-only version — Phase 5 takes ownership and replaces internals; keep the exported signatures)
server/service/planning/__tests__/{sectionOps,gridQueryBuilder}.test.js
```
Edits to other files: **none** (OVERVIEW §12 gets two added routes: `POST /offerings/:id/reletter`, `GET /offerings/:id`, `GET /sections/:pk/history`, `POST /sections/bulk-update` — add them in the same PR).

### 1.1 `permissionGate.js` — the seam between P4 and P5
Export exactly:
```js
assert(req, { action, cycle, departmentId })   // throws {http:403, code:'FORBIDDEN'} or {http:409, code:'CYCLE_LOCKED'|'CYCLE_STATE'}
scopeWhere(req, alias = 'o')                    // → { sql: 'AND o.department_id = ANY(:scopeDepartmentIds)', replacements: {...} }  ('' for admin)
```
Actions P4 uses: `GRID_READ`, `STRUCT_EDIT` (capacity/ID/merge/add/cancel/resplit), `OFFERING_EDIT`. **Initial implementation:** `req.user.role==='admin'` → allowed unless `cycle.status==='LOCKED'` (409 `CYCLE_LOCKED`) or `'DRAFT'` for STRUCT_EDIT (409 `CYCLE_STATE`); anyone else → 403 for everything except `GRID_READ` which also returns 403 until P5. P5 widens it for Dean/HOD read access.

---

## 2. Read endpoints (`gridController.js`, route order: literals before `/:id`)

### 2.1 `GET /cycles/:id/offerings`
Query params (all optional): `page=1`, `limit=50` (max 500), `sortField` ∈ whitelist `{batch, semester_no, course_code, course_title, credits, department, school, demand_count, sections_count, capacity_total, gap, updated_at}`, `sortDir`, `q` (ILIKE on `course_code`, `course_title`), `batch`, `semester`, `department_id`, `school_id`, `source`, `status`, `flag` ∈ `{needs_resection,no_demand,owner_unresolved,capacity_conflict,attribute_mixed}`, `has_sections` (`true|false`), `under_capacity=true` (`capacity_total < demand_count`). Multi-value filters are comma-separated (same convention as `annexureStudentCoursesQueryBuilder`).
Row shape:
```json
{ "id": 91, "batch":"UGLE2026", "semester":"Sem-3", "semester_no":3, "course_code":"ACCT201", "course_title":"Accounting for Managers", "credits":4,
  "area":"Finance","department":"Finance","school":"Faculty of Business","department_id":7,"school_id":2,
  "major":"Core","minor":"Core","demand_count":300,"major_demand":240,"secondary_major_demand":10,"minor_demand":50,
  "sections_count":8,"capacity_total":300,"enrolled_total":300,"gap":0,
  "capacity_resolved":40,"capacity_source":"CYCLE_DEFAULT","source":"DEMAND","status":"ACTIVE",
  "flags":{"needs_resection":false}, "updated_at":"…" }
```
`sections_count/capacity_total/enrolled_total` via `LEFT JOIN LATERAL (SELECT COUNT(*), SUM(capacity), SUM(enrolled) FROM app.plan_section s WHERE s.offering_id=o.id AND s.status='ACTIVE')`. `gap = capacity_total - demand_count`. `meta`: `{page,pages,total, totals:{demand, capacity, sections}}` for the **filtered** set.
**Scope:** always append `permissionGate.scopeWhere(req,'o')`.

### 2.2 `GET /cycles/:id/sections` (the Excel-shaped grid)
Same pagination/sort/filters as 2.1 plus: `section_id` (prefix ILIKE), `faculty_status` ∈ `{tbd,assigned,missing}` (`missing` = no PRIMARY row), `employment_type`, `has_remark`, `locked`, `merged`. Sort whitelist adds `section_id`, `capacity`, `pf_name`. Default sort: `batch, semester_no NULLS LAST, course_code, seq`.
Row (**keys mirror Excel columns** so the exporter and UI share it):
```json
{ "section_pk": 5512, "offering_id": 91, "academic_year":"AY 2027-28", "batch":"UGLE2026","semester":"Sem-3",
  "course_code":"ACCT201","course_title":"Accounting for Managers","credits":4,
  "section_id":"UGSEM3A","capacity":40,"enrolled":40,
  "major":"Core","minor":"Core","area":"Finance","department":"Finance","school":"Faculty of Business","department_id":7,
  "pf":{"faculty_id":123,"name":"Jaslene Bawa","type":"Regular","credits":4,"is_tbd":false,"is_new":false},
  "sf":null, "total_faculty_credits":4, "credits_ok":true,
  "remark":null,"is_merged":false,"merged_letters":null,"locked":false,"source":"ENGINE","status":"ACTIVE","updated_at":"…" }
```
- `major = COALESCE(sec.major_attribute, o.major_attribute)`, same for `minor`.
- `pf`/`sf`: `LEFT JOIN plan_section_faculty p ON p.section_pk=sec.id AND p.role='PRIMARY'` (and SECONDARY). `pf.name = COALESCE(faculty.name, p.faculty_name_raw)`.
- `credits_ok = (COALESCE(p.credits,0)+COALESCE(s.credits,0)) = o.credits` evaluated only when `p` exists, else `null`.
- `meta.totals = {sections, credits (Σ o.credits per section row), tbd_primary, missing_primary}` for the filtered set (**same maths as Excel Summary: one count and one credits-sum per section row**).
- Performance: filtered `COUNT(*)` + page query; both use the same `WHERE`. Required indexes exist from P1; add `CREATE INDEX IF NOT EXISTS ix_plan_offering_cycle_batch_sem ON app.plan_offering(cycle_id,batch,semester_no)` in a new file `server/db/planning/003_grid_indexes.sql` (P4 owns that file).

### 2.3 `GET /cycles/:id/sections/unique?column=` 
Distinct values for filter dropdowns; allowed columns `{batch, semester, department, school, area, source, employment_type}`; optional `search`; returns `{data:[…strings]}`. (Pattern: `annexureStudentCoursesController.getUnique`, but whitelisted via a map column→SQL expression.)

### 2.4 `GET /offerings/:id`
Offering + `sections[]` (each with pf/sf as 2.2) + `capacity_source` + `preview_sizes` (calls Rust `/v1/sectioning/plan` for the *current* resolved capacity so the UI can show "engine would produce [40,40,30,30]" next to the actual sections).

### 2.5 `GET /sections/:pk/history`
Last 50 `plan_audit_log` rows `WHERE entity='SECTION' AND entity_id=:pk` newest first, each with `diff(before,after)`.

---

## 3. Mutation endpoints

**Common mutation contract**
- Body may include `expected_updated_at` (ISO). If present and ≠ row `updated_at` → `409 {code:'STALE', data:<fresh row>}` (HODs/admins editing concurrently).
- Wrap in `sequelize.transaction`; first statement `SELECT … FROM plan_offering WHERE id=:id FOR UPDATE` (serialises all section ops of one offering).
- After success: `logAudit` (entity `SECTION|OFFERING`, before/after), set `updated_at=now()`, return `{data: <fresh row in 2.2 shape>, warnings:[…]}`.
- Response `warnings` always includes `UNDER_CAPACITY` when `Σ active capacity < offering.demand_count` after the change (never blocks).

### 3.1 `PATCH /sections/:pk` (`STRUCT_EDIT`)
Body whitelist: `capacity` (1..1000), `section_id` (string ≤ 40, uppercase, trimmed, or `null`), `major_attribute`, `minor_attribute` (through `normalizeAttribute`), `remark` (≤ 500), `locked` (bool).
Rules:
1. Any of `capacity|section_id|major_attribute|minor_attribute` changed ⇒ set `source='MANUAL'` and `locked=true` **unless** body has `keep_unlocked:true` (so the engine never silently overwrites a human decision).
2. `section_id` change: reject `409 DUPLICATE_SECTION_ID` if another ACTIVE section of the **same offering** has it. When changed, recompute `section_letters` via `/(SEM|TERM|T)\d+([A-Z]*)$/` and `merged_letters` via the doubled-letter tokenizer (copy `tokenize` semantics from P3 §3.2).
3. `capacity` change never changes `enrolled`.
4. `remark` is also editable by Dean/HOD via P6; P4's PATCH keeps it for admins only.

### 3.2 `PATCH /offerings/:id` (`OFFERING_EDIT`)
Body whitelist: `department_id`, `school_id`, `area` (owner override → resolve names from ids; set `flags.owner_locked=true`; clear `flags.owner_unresolved`), `major_attribute`, `minor_attribute`, `credits` (> 0, ≤ 12; if changed, return warning `CREDITS_CHANGED_CHECK_FACULTY_SPLIT` and list sections where V005 now fails), `status` (`ACTIVE|CANCELLED`; cancelling cascades `plan_section.status='CANCELLED'`; reactivating sets sections back to ACTIVE only if they were cancelled **by cascade** — track with `flags.cascade_cancelled_section_pks`), `capacity` (**course-level capacity** → see 3.3 policy upsert, then respond with `needs_resection:true`).

### 3.3 `POST /offerings/:id/resplit` (`STRUCT_EDIT`) — the "adjustable capacity" feature
Body `{capacity?: int, min_tail_ratio?: number, save_as_policy?: bool (default true), preview?: bool}`.
- **Preview (`preview:true`)** → *no writes*: resolve effective capacity (body override ?? current), call Rust `proxy.plan([{key, enrolled: remaining, cap, ratio_pct, strategy}])`, compute the section IDs with Node `sectionIdBuilder` (Phase 1) using the same rule resolution, and return
  `{sizes:[40,40,40,40,40,40,30,30], section_ids:["UGSEM3A",…], preserved:[{section_pk,section_id,capacity}], will_create:n, will_update:n, will_cancel:n}`. `remaining = demand_count − Σ enrolled(preserved)` where preserved = `locked` or `MANUAL` sections.
- **Apply (`preview:false`)**: if `save_as_policy` and `capacity` given → upsert `plan_course_policy(cycle_id, batch, course_code, capacity, min_tail_ratio)` (scope batch+course, the most specific level); then call Rust `apply` with `{cycle_id, mode:'REGENERATE_UNLOCKED', offering_ids:[id], dry_run:false, user_id}` synchronously (single offering is fast); return the fresh offering (2.4 shape).
- If offering `source` is `COPY_FORWARD|XLSX` the Rust call works because `offering_ids` is explicit (P3 §4.2-4).
- If Rust is unreachable → `502 {code:'ENGINE_DOWN'}` — never fall back to a Node reimplementation.

### 3.4 `POST /offerings/:id/sections` — add a section (`STRUCT_EDIT`)
Body `{capacity (required), letters?: 'C'}`. `seq=max(seq)+1`; letters = given (must be unused) or next free from `sectionLetters` (+ `SectionCoding` list via `loadLetterSource`); `source='MANUAL'`, `locked=false`; then `recomputeIds(offering)` (3.9). Returns warnings if a previously bare ID was renamed to `…A`.

### 3.5 `DELETE /sections/:pk` — cancel (`STRUCT_EDIT`)
Soft-cancel (`status='CANCELLED'`); keep faculty rows. Query `?hard=true` (admin) hard-deletes **only if** no faculty rows and `enrolled=0`, else `409 HAS_DEPENDENTS`. **Letters are never compacted automatically** (stable IDs once faculty were told); see `reletter` 3.8.

### 3.6 `POST /sections/merge` (`STRUCT_EDIT`)
Body `{section_pks:[a,b,…] (≥2), capacity?: int (default Σ), faculty_from_pk?: int (default = lowest seq), drop_faculty?: bool}`.
Validation: all ACTIVE, same offering, none already merged → `409 MERGE_INVALID`. If the merged-away sections carry faculty different from the kept section's and `drop_faculty!==true` → `409 MERGE_FACULTY_CONFLICT` with the list so the UI can ask.
Effect (one tx): kept = `faculty_from_pk` section (else lowest seq). `merged_letters = tokens of all letters in seq order` (flatten tokens already merged), `section_letters = join`, `is_merged=true`, `capacity = body.capacity ?? Σ capacities`, `enrolled = Σ`, `source='MANUAL'`, `locked=true`, `section_id = buildSectionId(rule, parsed, section_letters, {totalSections:2+ (force letters)})` — i.e. **merged sections always carry letters** (`UGTERM4ABCD`, matching the Excel). Merged-away sections: **hard-deleted** (their faculty rows cascade-deleted; the full before-state of every removed section + faculty is stored in `plan_audit_log.before` so it is recoverable). Result example from the workbook: A+B+C+D, cap 150 → `UGTERM4ABCD`.

### 3.7 `POST /sections/:pk/unmerge` (`STRUCT_EDIT`)
Requires `is_merged`. Splits back into one section per token in `merged_letters`: capacities = even split of the merged capacity (`ceil` first) — **original per-section capacities are not restored** (documented; the audit `before` still holds them); first token reuses the existing row (`is_merged=false`, `merged_letters=NULL`, letters = first token); others INSERT (`source='MANUAL'`). Faculty stays on the first section only. Then `recomputeIds`.

### 3.8 `POST /offerings/:id/reletter` (`STRUCT_EDIT`)
Compacts letters of ACTIVE, **unlocked** sections to `A,B,C…` in `seq` order (skipping letters held by locked/merged sections), rebuilding IDs. Returns the list of `{section_pk, old_id, new_id}` (UI shows a confirm dialog from `preview:true` first).

### 3.9 `sectionOps.recomputeIds(offeringId, tx)` — single source of truth for IDs in Node
1. Load offering (+ cycle config `single_section_suffix`), ACTIVE sections ordered by `seq`, rules, letter source.
2. `parsed = normalizeSemester(offering.semester)`; `rule = resolveRule(...)`.
3. `used = ∪ tokens(letters of locked sections and merged sections)`.
4. `total = count(active sections)`; for each section in `seq` order: **skip** if `locked && section_id manually set` (i.e. `source='MANUAL' && locked`); merged → keep; else if `total===1 && suffix==='NONE' && !is_merged` → bare ID, letters `NULL`; else letters = next free; `section_id = buildSectionId(...)`.
5. Uniqueness check; on collision throw `DUPLICATE_SECTION_ID` (rolls back).
Pure helper `assignLetters({sections, used, source})` is unit-tested without a DB.

### 3.10 `POST /sections/bulk-update` (admin)
Body `{section_pks:[≤500], patch:{locked?: bool, capacity?: int}}`; one tx; one audit row per section; returns `{updated:n, skipped:[{pk,reason}]}`.

---

## 4. Validation & error table (all endpoints)
| Code | HTTP | When |
|---|---|---|
| `VALIDATION` | 400 | bad type/range, unknown field in body (strict whitelist) |
| `FORBIDDEN` | 403 | `permissionGate` |
| `NOT_FOUND` | 404 | cycle/offering/section missing |
| `STALE` | 409 | `expected_updated_at` mismatch |
| `CYCLE_LOCKED` / `CYCLE_STATE` | 409 | status machine |
| `DUPLICATE_SECTION_ID` | 409 | V004 |
| `MERGE_INVALID` / `MERGE_FACULTY_CONFLICT` | 409 | merge rules |
| `HAS_DEPENDENTS` | 409 | hard delete blocked |
| `ENGINE_DOWN` | 502 | Rust unreachable |

## 5. Tests
- `sectionOps.test.js` (pure): `assignLetters` — fresh (`A,B,C`), skipping used `B` → `A,C,D`, passing `AA` after `Z`; bare→`A` transition when a 2nd section is added; merged letters flatten (`['A','B']+['C']→'ABC'`); unmerge even split `150 → 25×6`, `101 → [51,50]`.
- `gridQueryBuilder.test.js`: each filter produces parameterised SQL (assert **no** user text inside the SQL string), unknown sort field falls back to default.
- Manual API script `server/scripts/planning/smoke_grid.md` (curl list with sample bodies) — include in PR.

## 6. Acceptance checklist
- [ ] Grid endpoint returns Excel-shaped rows; `meta.totals.sections`/`credits` equal `COUNT(*)`/`SUM(credits)` of the filtered rows (compare with the baseline cycle from P2: 1,799 / 4,537 with no filters).
- [ ] Capacity change via `PATCH /sections/:pk` locks the row; a later Rust `REGENERATE_UNLOCKED` leaves it untouched.
- [ ] `resplit` preview for demand 300, cap 40 returns `[40,40,40,40,40,40,30,30]` and IDs `UGSEM3A…H`; apply with cap 25 → twelve sections of 25 (`300/25`, no remainder) and the policy row is saved.
- [ ] Add section to a single-bare-ID offering renames first section to `…A`.
- [ ] Merge `A..D` (cap 150) → `UGTERM4ABCD`; unmerge → 4 sections of 38/38/37/37.
- [ ] `STALE` returned on concurrent edit; audit history lists every change.
- [ ] Non-admin gets 403 on all P4 routes (until P5).
