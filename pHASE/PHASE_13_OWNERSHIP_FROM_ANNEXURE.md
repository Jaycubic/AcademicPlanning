# PHASE 13 — Course Ownership Derived from the Annexure (no Excel)

**Owner:** Member B (backend) + Member C (UI tab)  **Needs:** P12 merged
**Why:** *Area / Department / School* of every course is already in the **Annexure**. The first build seeded `plan_course_owner` from the Excel and used the Annexure only as a weak last fallback (my original P2 §3.3 got this order wrong). Result: hundreds of "unresolved owners" that should never exist. This phase makes the **Annexure the source of truth**, and turns the Course Owners screen into an **exceptions list**.

> **Antigravity prompt header:** *Replace the owner-resolution chain and the Course Owners UI exactly as specified. Do not read the Excel anywhere. Run the §2 coverage SQL first and paste the output in the PR — it tells us how much of the catalogue resolves automatically.*

---

## 1. Facts from the schema (`AcademicPlanning.sql`)
- `app.annexure` has **`department` (text)** and **`area` (text)** per row (plus `course_code`, `batch`, `academic_year`, …). It has **no `school` column**.
- `app.area(name, department_id)` → `app.department(description, school_id)` → `app.school(description, …)`. So **school is derived from department**, department can also be derived from area.
- `plan_course_owner` (cycle-independent) exists; `plan_offering` snapshots `area, department, school, department_id, school_id`.
- ⚠ The dump has no rows, so the quality of the Annexure text (spelling, `&` vs `and`, trailing spaces, an `area` that is a *major* rather than the teaching area) is **unknown**. §2 measures it.

## 2. Task 0 — Coverage report (run first; attach output)
File `server/scripts/planning/ownershipCoverage.js` (read-only; arg `--ay "2027-28"`, defaults to newest `annexure.academic_year`). Runs and prints these as tables:
```sql
-- A) uniqueness of ownership per course code
SELECT COUNT(*) AS codes,
       COUNT(*) FILTER (WHERE n_dept = 1) AS single_department,
       COUNT(*) FILTER (WHERE n_dept > 1) AS multi_department
FROM (SELECT course_code, COUNT(DISTINCT lower(trim(department))) n_dept
      FROM app.annexure WHERE academic_year = $1 GROUP BY course_code) t;

-- B) Annexure department text that does NOT match the Department master
SELECT lower(trim(a.department)) AS dept_text, COUNT(DISTINCT a.course_code) AS courses
FROM app.annexure a
LEFT JOIN app.department d ON lower(trim(d.description)) = lower(trim(a.department))
WHERE a.academic_year = $1 AND d.id IS NULL GROUP BY 1 ORDER BY 2 DESC;

-- C) Annexure area text that does NOT match the Area master
SELECT lower(trim(a.area)) AS area_text, COUNT(DISTINCT a.course_code) AS courses
FROM app.annexure a
LEFT JOIN app.area ar ON lower(trim(ar.name)) = lower(trim(a.area))
WHERE a.academic_year = $1 AND ar.id IS NULL GROUP BY 1 ORDER BY 2 DESC;

-- D) Departments that cannot reach a school
SELECT id, description FROM app.department WHERE school_id IS NULL;

-- E) Disagreement: annexure.department vs the department of annexure.area
SELECT COUNT(DISTINCT a.course_code) AS courses_with_disagreement
FROM app.annexure a
JOIN app.area ar ON lower(trim(ar.name)) = lower(trim(a.area))
JOIN app.department d ON d.id = ar.department_id
WHERE a.academic_year = $1 AND lower(trim(d.description)) <> lower(trim(a.department));
```
Output ends with a one-line verdict: `resolvable_automatically ≈ X% | needs_name_mapping = N texts | genuinely_ambiguous = M codes`. **If `multi_department` is large (> 15 %), stop and send the numbers back** — the tie-break rules in §4 may need a client decision.

---

## 3. Owns / Edits
**Create**
```
server/db/planning/005_master_alias.sql
server/models/planning/PlanMasterAlias.js            (+ register in models/planning/index.js)
server/service/planning/ownership/nameNorm.js
server/service/planning/ownership/ownerDeriver.js
server/service/planning/ownership/ownershipQueries.js
server/controllers/planning/ownershipController.js
server/routes/planningOwnershipRoutes.js             (+ 1 line in app.js PLANNING block)
server/scripts/planning/ownershipCoverage.js
server/service/planning/ownership/__tests__/{nameNorm,ownerDeriver}.test.js
src/components/planning/console/OwnershipTab.jsx
src/components/planning/console/OwnershipCandidates.jsx
src/components/planning/console/MapNameDialog.jsx
src/services/planning/ownershipService.js
```
**Edit**
```
server/service/planning/ownerResolver.js          (new chain, §4)
server/service/planning/demandService.js           (preload derived map; pass to resolver)
server/service/planning/copyForwardService.js      (use same resolver for owner)
server/service/planning/preflightService.js        (+ OWNER_COVERAGE check, §6)
server/service/planning/guide/readiness.js         (DATA_QUALITY uses ownership summary)
server/controllers/planning/ownerController.js     (keep GET/PUT/DELETE by code; remove bulk; PUT sets source='MANUAL')
src/pages/planning/PlanningConsole.jsx             (tab label + panel → OwnershipTab)
src/components/planning/console/DemandCard.jsx     (owner_unresolved link → Ownership tab)
src/services/planning/cycleService.js              (remove listOwners/bulkOwners usage after P15)
```
**Delete (in P15, not here):** `OwnersTab.jsx`, `seedCourseOwnersFromXlsx.js`.

---

## 4. Backend — derivation rules (`ownership/ownerDeriver.js`, **pure + tested**)

### 4.1 `nameNorm.js`
`normName(s)`: lowercase → trim → replace `&` with ` and ` → remove all chars except letters/digits/space → collapse spaces. (`"Humanities & Languages "` ≡ `"humanities and languages"`.) Used for **every** comparison with master tables and aliases.

### 4.2 Master loading
Once per run: `departments` (`id, description, school_id`), `schools` (`id, description`), `areas` (`id, name, department_id`), and `plan_master_alias` rows. Build maps keyed by `normName`: `deptByName`, `areaByName`, plus alias overlays (`kind='DEPARTMENT'|'AREA'`, `alias_norm → target_id`). **Alias wins over direct match.**

### 4.3 `deriveAll(annexureRows, masters, {prefer_ay})` → `Map(course_code → OwnerResult)`
Input rows: `SELECT course_code, department, area, batch, academic_year, COUNT(*) rows FROM app.annexure GROUP BY …` (small). For each `course_code`:
1. **Rows source:** use rows of `prefer_ay` (the cycle's `annexure_academic_year`); if none, use rows of the **most recent** academic year that contains the code (`flags.owner_from_ay = <year>`). (Covers copy-forward courses absent from this year's Annexure.)
2. **Candidates:** group by `(normName(department), normName(area))` → `{department_text, area_text, rows, batches:Set}`.
3. **Resolve each candidate to the masters:**
   - `department_id` = alias/direct match on department text; **else** the `department_id` of the matched **area** (`areaByName`); else `null`.
   - `school_id` = `department.school_id`; `school` = name.
   - `area_id` = alias/direct match on area text (nullable; area text is kept even if unmatched).
   - A candidate is **valid** iff `department_id` and `school_id` are both set.
4. **Choose:**
   - exactly 1 valid candidate → `method:'ANNEXURE_UNIQUE'`, `confidence:'HIGH'`.
   - >1 valid candidates with the **same department** (different areas) → same department; area = candidate with most `rows`; `method:'ANNEXURE_UNIQUE'`.
   - >1 valid candidates, different departments → **prefix rule** (no ML): `prefix = /^[A-Z]+/.exec(course_code)`; `prefixTable[prefix]` = department counts among codes that were `ANNEXURE_UNIQUE` (second pass). If the top department of the prefix has `≥ 3` unique codes and `≥ 80 %` share **and** is one of the candidates → choose it, `method:'ANNEXURE_PREFIX'`, `confidence:'MEDIUM'`.
   - otherwise → candidate with the **most rows** (tie → lowest `department_id`, deterministic), `method:'ANNEXURE_MAJORITY'`, `confidence:'LOW'`, `ambiguous:true`.
   - zero valid candidates → `unresolved:true`, `reason`: `UNKNOWN_DEPARTMENT_TEXT` (list the raw texts), `NO_ANNEXURE_ROWS`, or `DEPARTMENT_HAS_NO_SCHOOL`.
5. Result shape: `{course_code, department_id, department, school_id, school, area_id, area, method, confidence, ambiguous, unresolved, reason, candidates:[{department_id,department_text,area_text,rows,batches:[…],valid}]}`.

### 4.4 `ownerResolver.resolveOwner` new chain (replace the existing one; same return shape + `method`, `confidence`, `ambiguous`)
1. **Manual override** — `plan_course_owner` row with `source='MANUAL'` (admin decision). `source='XLSX'` rows are **ignored** (and removed by the cleanup in P15).
2. **Annexure derivation** — `derivedMap.get(code)` if `!unresolved`.
3. **Prior plan** — `priorOfferingsMap` (only for courses with no Annexure rows at all).
4. **Unresolved.**
`demandService` / `copyForwardService` build `derivedMap` once per run (one query) and pass it in; **no per-row queries**.

### 4.5 Data
`005_master_alias.sql`:
```sql
CREATE TABLE IF NOT EXISTS app.plan_master_alias (
  id SERIAL PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('DEPARTMENT','AREA')),
  alias_norm TEXT NOT NULL,                  -- normName(raw text from the Annexure)
  raw_example TEXT,
  target_id INTEGER NOT NULL,                -- department.id or area.id
  created_by INTEGER, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (kind, alias_norm)
);
```
`plan_course_owner`: no schema change; semantics → **overrides only**.

### 4.6 Endpoints (`planningOwnershipRoutes.js`; admin for writes, planners read)
| Route | Behaviour |
|---|---|
| `GET /cycles/:id/ownership/summary` | `{total_courses, by_method:{ANNEXURE_UNIQUE,ANNEXURE_PREFIX,ANNEXURE_MAJORITY,MANUAL,PRIOR_PLAN}, ambiguous, unresolved, overrides, unmapped_names:[{kind,text,courses}]}` (courses = codes of this cycle's offerings; if no offerings yet, codes of the Annexure year). |
| `GET /cycles/:id/ownership?status=attention|unresolved|ambiguous|overridden|all&q=&page&limit` | items per §4.3 result + `override` (the MANUAL row or null) + `offerings` (count in this cycle). Default `attention` = unresolved + ambiguous. |
| `PUT /course-owners/:code` | body `{department_id, area_id?|area?, note?}` → upsert `source='MANUAL'`; derive `school` from department; sets `flags.owner_locked` on this cycle's offerings of that code? **No** — overrides apply on the next demand run; response includes `affects_offerings:n` and `needs_demand_rerun:true`. |
| `DELETE /course-owners/:code` | remove override → derivation applies again. |
| `POST /cycles/:id/ownership/apply` | re-resolves owner columns of **existing** offerings (all or `course_codes`) without re-running demand (skips offerings with `flags.owner_locked`) and returns counts. The UI calls this after fixes so users do not need to recalc demand. |
| `GET /master-aliases` · `POST /master-aliases {kind, raw_text, target_id}` · `DELETE /master-aliases/:id` | alias CRUD; POST normalises `raw_text` with `normName`, returns updated `unmapped_names`. |

---

## 5. UI — "Course Ownership" (replaces the *Course Owners* tab)

`OwnershipTab.jsx` (Console tab label **Course Ownership**).
- **Intro text (exact):** *"Department, School and Area are taken from the Annexure automatically. You only need to review the courses below if the system is unsure."*
- **Tiles** (from summary): *Resolved automatically* (sum of ANNEXURE_*) · *Needs a decision* (ambiguous, orange) · *Cannot resolve* (unresolved, red) · *Manual overrides* (blue). All-green state: "Nothing to review ✔".
- **Filter chips:** *Needs attention* (default) · *Cannot resolve* · *Unsure* · *Overridden* · *All*; search.
- **Table:** Course code · Title · **Chosen owner** (Department · School · Area + confidence chip HIGH/MEDIUM/LOW + method tooltip) · Offerings · Action.
  - Row expand → `OwnershipCandidates`: each candidate as a radio card (`department_text → matched department`, area, "found in N Annexure rows, batches …", ✓ valid / ⚠ not in master). **Use this owner** → `PUT /course-owners/:code`. **Remove override** when overridden.
  - Unresolved rows show the reason in plain words ("The Annexure says 'Hum & Lang' but no department has that name") and a **Map this name…** button → `MapNameDialog` (select the correct department/area from master list → `POST /master-aliases`) which fixes **all** courses using that text at once.
- Footer button **Apply to this plan** → `POST /cycles/:id/ownership/apply`, toast "Updated N offerings".
- **Remove:** "Paste from Excel", bulk upload, `unresolved` Excel-oriented filters.
- Reading rule: **never** show raw ids; always names.
- `DemandCard` warning `owner_unresolved` → button *Review ownership* (switches tab, `status=unresolved`).

---

## 6. Gates elsewhere
- `preflightService`: new check `OWNER_COVERAGE` (WARN): unresolved > 0 → list ≤ 50 `{course_code, reason}`; never a blocker.
- `readiness.DATA_QUALITY` and the `→ FACULTY_ENTRY` transition: block only on `unresolved > 0` (**ambiguous does not block**; it is advisory).
- Offerings keep the snapshot columns; HOD/Dean visibility (`department_id`) works because derived ids are filled.

## 7. Tests (must exist)
`nameNorm` (`&`/`and`, punctuation, spaces) · `ownerDeriver`: unique; same dept different areas; two depts with prefix winner (needs ≥3 unique & ≥80 %); two depts tie → lowest id + `ambiguous`; area-fallback department; alias overrides direct miss; dept without school → `DEPARTMENT_HAS_NO_SCHOOL`; code only in an older AY → `owner_from_ay`; MANUAL override beats everything; XLSX-sourced override ignored. UI: `OwnershipTab` renders each tile state; `MapNameDialog` posts alias.

## 8. Acceptance
- [ ] Coverage report attached with verdict line.
- [ ] After "Calculate demand" on the real DB, **Cannot resolve = only genuinely unknown names**; the Excel is never touched (`grep -rn "xlsx" server/service/planning/ownership` → none).
- [ ] Mapping one unknown department text fixes all its courses without recalculating demand (via *Apply to this plan*).
- [ ] An admin override survives re-running demand; deleting it returns to the Annexure value.
- [ ] HODs of a department see its courses without any manual owner entry.
