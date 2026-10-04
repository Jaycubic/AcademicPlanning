# AcademicPlanning — Course Planning Engine: OVERVIEW

> **Audience:** 3 engineers using Antigravity on the existing source. **Author role:** architect (no code written here, only instructions).
> **Read this file fully before opening any Phase doc.** Every Phase doc assumes the vocabulary, contracts and rules defined here.

---

## 1. Goal (one paragraph)

Today the university's yearly **Academic Planning** (which course, which batch, which semester, how many sections, who teaches, how many credits) is built by hand in Excel (`Academic_Planning_AY_2027-28.xlsx`, 6 tabs, 1,799 section-rows). We are building the **rule-based (no ML)** system that produces the same workbook: *Annexure (rulebook) + StudentsMajorMinor (who picked what) → demand per course → sections (A, B, C…) → Deans/HODs assign Primary/Secondary faculty → summaries & faculty sufficiency → Excel export identical in shape to today's file.* It must also be **ready for the later Timetable project** (classrooms, sessions).

**Success test:** run the system for AY 2027-28 and the exported workbook matches the manual one on the *golden numbers* in §9.

---

## 2. The "story" — which existing files matter (and nothing else)

| Concept | File (read this, ignore the rest) | What it gives us |
|---|---|---|
| Rule book | `server/models/Annexure.js` | Per `academic_year + batch + semester + course_code + area`: credits, `capacity` (default per course), `attribute` (Core/Elective), `department`, `area`, `sessions`. `credits` is **TEXT**. |
| Who picked what | `server/models/StudentsMajorMinor.js` | Per student: `batch`, `major`, `secondary_major`, `minor`. |
| Existing allocation | `server/controllers/annexureStudentCoursesController.js` (esp. the `populateQueue.process('populate')` SQL) | Joins `annexure.area == major / secondary_major / minor` **and** `annexure.batch == student.batch`, filtered by `criteria.enabled` academic years, `TRUNCATE`s and rebuilds `app.annexurestudentcourses`. Uses Bull + Redis + `global.io`. |
| Allocation read-APIs | `annexureStudentCoursesStatsController.js`, `annexureStudentCoursesStudentsController.js`, `utils/annexureStudentCoursesQueryBuilder.js`, `routes/annexureStudentCoursesRoutes.js` | Student-level stats. **They are not the planning Summary** (see §6). |
| Section letters | `server/models/SectionCoding.js` (`code` unique, `section_alphabet`), `controllers/sectionCodingController.js`, UI in `src/pages/SDAHManager.jsx` tab 5 | Existing master list for section letters. **Actual rows are unknown to us — Phase 1 discovery script must dump them.** |
| Org structure | `models/School.js` (has `dean`, `email_id`), `Department.js` (`school_id`), `Area.js` (`department_id`), `Hod.js` (`email`, `department_id`, `active`), `Faculty.js` (`department_id`, `area_id`, `regular_visiting`, `workload`, `active`) | Ownership chain Area→Department→School, and who may edit what. |
| Prior-year plan (first years) | `models/FoundationCorePlanning.js` + `controllers/foundationCorePlanningController.js` + `importFoundationCorePlanningController.js` | Existing year-plan table: has `section_id`, `capacity`, `faculty_name`, `regular_visiting`, `department`, `area`, `school`. Precedent + possible copy-forward source. |
| Feedback | `models/EndTermSemFacultyFeedback.js` | Keyed by **name strings**: `primary_faculty_full_name`, `secondary_faculty_full_name`, `third_…`, `fourth_…`, with `*_instructor_average`, `*_response_count`, `*_instructor_weighted_average`, `term`, `course_offering` (text). |
| Later project | `models/ClassroomMaster.js` (`capacity` is **TEXT**, `classroom_type`) | Timetable readiness only. |
| Conventions to copy | `server/app.js` (route mounting at ~L214-258; `sequelize.sync()` at L337, **no `alter`**), `middleware/auth.js` (`validateToken`, `requireAdmin`; JWT payload = `{userId, username, role, fpHash}`; roles seen: `admin`, `Faculty`, `user`), `server/queues/*` + `server/workers/*` (BullMQ), `rust-masterclass-service/` (Rust microservice pattern), frontend `src/App.jsx`, `src/constants/navigation.js`, Chakra UI v2 pages, per-feature `src/services/*Service.js` (axios + `x-device-id`). |

---

## 3. What the Excel actually encodes (reverse-engineered — treat as spec)

### 3.1 Tab 1 `Academic Planning AY 2027-28` (and tab 2 `Unique Course 27-28`)
One row **per section**. Columns → system fields:

| Excel col | Meaning | System field |
|---|---|---|
| A Academic Year (`AY 2027-28`) | cycle | `plan_cycle.academic_year` |
| B Batch (`UGLE2026`, `UGLE2027/BDES2027`, `PGB2027`, `MSC2026`, `PGPEI2027`, `PHD2027`, `BDES2025` …) | cohort | `plan_offering.batch` |
| C Semester (`Sem-3`, `Term 1`, `Term-4`, `Sem-1/2`, `Summer Term`) | period | `plan_offering.semester` (raw) + `semester_no` (parsed) |
| D/E/F Code/Title/Credits | course | `plan_offering.*` |
| G Section ID (`UGSEM3A`) | section | `plan_section.section_id` |
| H Capacity | section cap | `plan_section.capacity` |
| I Major / J Minor (`Core`/`Elective`/`-`) | how the course counts for Major vs Minor students | `plan_offering.major_attribute` / `minor_attribute` (section may override) |
| K Area / L Department / M School | owner | `plan_offering.area/department/school` |
| N PF Regular/Visiting, O PF name, P PF credits | primary faculty | `plan_section_faculty` role `PRIMARY` |
| Q SF name, R SF type, S SF credits | secondary faculty | `plan_section_faculty` role `SECONDARY` |
| T Remark | free text | `plan_section.remark` |
| U `=P+S`, V `=U=F` | **integrity check: PF credits + SF credits must equal course credits** | rule V005 |

### 3.2 Facts measured from the file (design inputs, not guesses)
- **Section ID grammar:** `{PROGRAM}{UNIT}{N}{LETTERS}`. Examples: `UGSEM3A`, `PGTERM1B`, `MSCSEM2A`, `PGPEIT1A`, `PHDSEM1A`. First-year combined cohort `UGLE2027/BDES2027` uses **`UGTERM4`** for *all* of Terms 1-4 (fixed number 4). `UGLE2026` Term 1/2 foundation rows use `UGTERM1/2`.
- **Single vs multi section:** an offering with exactly **one** section uses the **bare ID** (`UGSEM3`, no letter) — 730 of 828 single-section offerings do. Offerings with **≥2** sections use letters starting at `A` (`UGSEM3A`, `UGSEM3B`…). Rule is configurable: `plan_cycle.config.single_section_suffix = "NONE"` (default) | `"A"`.
- **Letters go past Z by doubling:** `…Y, Z, AA, BB, CC, DD…` (seen in `UGTERM4MNAABBCCDD`).
- **Merged sections** exist: `UGTERM4ABCD` (cap 150), `UGTERM4OPQRST`, `UGTERM4GH` (cap 60 = two 30-sections G+H). A bare `UGTERM4` with cap 750 (Financial Literacy) and `UGSEM5` cap 300 (HRMS341) are single huge sections.
- **107 of 1,799 rows have no Section ID** (91 are `Sem-1/2` first-year electives). 20 rows have blank capacity; one is the string `"30 - 50"`.
- **Capacity distribution:** 40 (1,156 rows), 30 (237), 25 (139), 60, 20, 50, 75, 150 … → default 40, but heavily course-specific → **adjustable per course/batch/section**.
- **Dirty vocab to normalise:** semesters `Term 4` vs `Term-4`; attributes `core`/`Core`/`NA`/`--`/`-`/blank; area `EXPERIENCE DESIGN` (caps); faculty names with titles (`Prof. Nehal Shah` vs `Nehal Shah`) and joint names (`Prof Sujit Shedage/Prof Faizul Haque`, `Prof. Purvi & Prof. Subhadra`).
- **Faculty types seen:** `Regular` (535), `Visiting` (1,234), `Adjunct` (24), `Academic Specialist` (6). **`TBD` is a legitimate value: 1,030 of 1,799 rows (57%) are TBD.**
- **Credit split:** 25 rows have a secondary faculty; PF credits + SF credits = course credits (e.g. 3 = 2 + 1).
- **Ownership is ambiguous for 36 course codes** (same code appears under >1 department/area) → ownership is stored **per offering**, not only per course.
- **`Unique Course` tab = FIRST occurrence of each `Course Code` in tab-1 order** (verified: 909/909 rows match; credits sum 2,420). Same code appears in many batches (62 codes in >1 batch).

### 3.3 Other tabs
| Tab | Formula / rule |
|---|---|
| `Summary` | Two pivots over tab 1 (**section rows**): by School and by Department → `COUNTA(Course Code)` (= number of section rows) and `SUM(Credits)` (= sum of section rows' credits). Grand total 1,799 / 4,537. |
| `Unique Course Summary` | Same pivot over `Unique Course` tab (909 / 2,420). |
| `Faculty Sufficiency` | per Department: `B = SUMIFS(credits by dept)`; `C = ROUNDUP(B/12,0)` (**12 credits = one FTE workload**); `D = COUNTIFS('Faculty List'!Department)`; `E` = **hard-coded numbers that do NOT equal D−C** (CDS: 15−27=−12 but E=−9). → **Open Question Q1.** |
| `Faculty List` | 204 faculty: Emp Code, Name, DOJ, Designation, Faculty-of (school), Reporting Manager, Department, Area. Strength = count per department. |

---

## 4. Target architecture

```
                 ┌─────────────────────────────────────────────────────────────┐
                 │                     React (Chakra v2)                        │
                 │  Admin Console (P7) · Planning Grid (P7) · Dean/HOD UI (P8)  │
                 │  Summaries/Sufficiency/Export (P9)                           │
                 └───────────────────────────────┬─────────────────────────────┘
                                                 │  /api/planning/*  (JWT, x-device-id)
┌────────────────────────────────────────────────▼────────────────────────────────────────────┐
│ Node/Express  (server/)                                                                        │
│  P1 cycles/config/rules/models  P2 demand+copy-forward  P4 grid CRUD  P5 scope+workflow          │
│  P6 faculty+feedback            P9 summaries+export+timetable-feed                               │
│  BullMQ queue `planning` (+ socket.io `planning:*` events)                                      │
└───────────────┬──────────────────────────────────────────────────────┬──────────────────────┘
                │ SQL (Sequelize / raw)                               │ HTTP, X-Internal-Key
                ▼                                                      ▼
        PostgreSQL schema `app`                          Rust `rust-planning-service` (127.0.0.1:8088)   (P3)
  (existing tables + new `plan_*`)  ◄── sqlx ───────────  • sectioning plan + apply (writes plan_section)
                                                          • cycle validation (rules in §7)
```

**Why Rust here (decision record):** you provided `rust-masterclass-service` as the house pattern (actix-web + sqlx + `X-Internal-Key` + Node proxy + systemd + Makefile). The sectioning and validation logic is **pure, deterministic, heavily unit-testable**, so it lives in an isolated Rust crate with golden tests. Everything that needs Sequelize models, Redis, auth, or socket.io stays in Node. *Honest note:* data volume is small (≈2k rows); Rust is chosen for isolation/testability and consistency with your stack, not raw speed. The sectioning *contract* (Phase 3 §3.2) is language-agnostic, so it could be re-implemented in Node without touching any other phase.

### 4.1 Pipeline (the whole product in 7 steps)
1. **Cycle** is created for an academic year (P1), with config (default capacity 40, etc.).
2. **Preflight + Demand** (P2): count distinct students per `(batch, semester, course_code)` from `annexurestudentcourses` for that AY → `plan_offering`.
3. **Copy-forward** (P2): first-years, PG, foundation & anything with no demand are copied from the previous cycle (batch years shifted −1 to find the source).
4. **Sectioning** (P3): offerings → sections with IDs (`UGSEM3A…`), balanced sizes, merge support.
5. **Adjust** (P4): admin tweaks capacity per course/section, re-splits, merges, adds, cancels — locked sections survive re-runs.
6. **Faculty entry & approval** (P5/P6/P8): HODs fill PF/SF/type/credits/remark (with feedback scores), submit; Deans approve/return; admin locks.
7. **Reports & export** (P9): Summary, Unique Course, Faculty Sufficiency, Faculty List, plus the 20-column sheet → `.xlsx` identical to today's.

### 4.2 Cycle status machine
`DRAFT → DEMAND_READY → SECTIONED → FACULTY_ENTRY → UNDER_REVIEW → LOCKED`
- Backward moves allowed by admin only: `SECTIONED ⇢ DEMAND_READY` (re-run demand), `UNDER_REVIEW ⇢ FACULTY_ENTRY`, `LOCKED ⇢ UNDER_REVIEW` (requires reason, audit-logged).
- Edits by role/status are defined once, in P5 §4 table. Nobody else re-implements them.

---

## 5. Data model (summary — full DDL in Phase 1)

New tables (schema `app`, models in `server/models/planning/`):
`plan_cycle`, `plan_course_policy`, `plan_section_id_rule`, `plan_course_owner`, `plan_offering`, `plan_section`, `plan_section_faculty`, `plan_submission`, `plan_faculty_alias`, `plan_audit_log`.
Altered existing table: `app.annexurestudentcourses` + `source_type TEXT`, `annexure_id INTEGER` (so we can tell **Major vs Secondary-major vs Minor** route — needed for Excel cols I/J — and trace to the rule row).

**Capacity resolution order (single function, `resolveCapacity`, used by P2/P3/P4):**
`section override` > `policy(batch+course)` > `policy(course)` > `policy(area)` > `annexure.capacity (if >0)` > `cycle.default_capacity (40)`.

---

## 6. Known weaknesses in existing code we deliberately do NOT fix in place
- `annexureStudentCoursesController.populate` **TRUNCATEs the whole table globally** and runs from `criteria.enabled` years. We **do not change that behaviour**; the planning engine *reads* the table and refuses to run if the target AY isn't present (P2 preflight). Only one additive change: emit `source_type` and `annexure_id` in the 3 `SELECT`s (P1 Task 7).
- `annexureStudentCoursesStatsController` computes **student-level** stats. The Excel `Summary` is **section-level**. We leave the old controller untouched and add `planningSummaryController` (P9). Don't "fix" the old one.
- A student reaching a course through both Major and Minor appears twice (UNION ALL). **Always `COUNT(DISTINCT student_id)`** when counting demand.

---

## 7. Validation rule catalogue (shared IDs — implement once, reference everywhere)

| ID | Severity | Rule | Implemented in |
|---|---|---|---|
| V001 | ERROR | Offering with `demand_count>0` has no active section | Rust (P3) |
| V002 | ERROR | `SUM(section.capacity)` < `demand_count` | Rust |
| V003 | WARN | Active section has NULL `section_id` | Rust |
| V004 | ERROR | Duplicate `section_id` within one offering | Rust |
| V005 | ERROR (on submit) | `PF credits + SF credits ≠ course credits` (when PF set) | Node per-edit (P6) **and** Rust cycle-level |
| V006 | WARN | PF missing/TBD (Excel has 57% TBD — config `allow_tbd_on_submit=true`) | Node/Rust |
| V007 | ERROR | SF set but PF missing/TBD | Node/Rust |
| V008 | WARN | Faculty named but employment type empty | Node/Rust |
| V009 | WARN | Faculty planned load > `faculty.workload` (default 12) | Node (P9) |
| V010 | ERROR | `capacity` < 1 or > 1000 | Node/Rust |
| V011 | ERROR | Offering owner (department/school) unresolved | Rust |
| V012 | ERROR | `credits` not numeric | Rust |
| V013 | ERROR | Duplicate offering key `(cycle,batch,semester,course_code)` | DB unique |
| V014 | ERROR | Merged section's `merged_letters` don't all exist/cancelled-consistent | Node (P4) |

Findings shape (everywhere): `{ rule: "V002", severity: "ERROR", offering_id, section_pk, message, hint }`.

---

## 8. Cross-cutting conventions (all phases)

1. **No ML.** Pure rules. Every rule has a unit test with a hand-computed case.
2. **API prefix:** `/api/planning/…`. Auth: `validateToken` on everything; admin-only endpoints add `requireAdmin`; Dean/HOD endpoints use `planningScope` (P5). Responses: success `{ data, meta? }`; failure `{ message, code, details? }` with HTTP 4xx/5xx. (Old controllers return raw arrays; **new code uses the envelope**.)
3. **Naming:** tables `plan_*`; Sequelize models `Plan*`; files `server/models/planning/Plan*.js`; routes `server/routes/planning*Routes.js`; controllers `server/controllers/planning/*Controller.js`; services `server/service/planning/*.js`.
4. **Audit:** every mutation writes `plan_audit_log` through `server/service/planning/auditLogger.js` (P1).
5. **Jobs:** long work (demand run, sectioning apply, export) → BullMQ queue `planning` (`server/queues/planningQueue.js`, `server/workers/planningWorker.js`), progress via `global.io.emit('planning:job', {jobId, state, progress, result|error})`.
6. **Idempotency & locks:** engine re-runs **never** overwrite rows with `locked=true` or `source='MANUAL'` (P3/P4 define precisely).
7. **Migrations:** `sequelize.sync()` creates new tables but **never alters existing ones**. Every schema change ships as an idempotent SQL file in `server/db/planning/NNN_*.sql` (P1) *and* the matching model.
8. **Secrets/env:** new env keys listed in P1 §6 and P3 §6. Never commit `.env`.
9. **Frontend:** Chakra UI v2 only (no new UI libs), one `src/services/planning/*` HTTP layer, pages in `src/pages/planning/`.
10. **PR rules:** one PR per Phase task-group; PR description lists files touched against the Phase doc; do not touch files in another Phase's "Owns" list.

---

## 9. Golden numbers (the Excel is the acceptance test)

Import the workbook into a baseline cycle (P2 Task 8) and assert (P9 parity endpoint):

| Metric | Expected |
|---|---|
| Section rows | **1,799** |
| Sum of credits over section rows | **4,537** |
| Unique course codes | **909** |
| Sum of credits over unique rows | **2,420** |
| By School (rows / credits) | Business 464/1,157 · Communication 264/644 · CDS 105/315 · Design,Art&Perf 209/523 · Liberal Ed 757/1,898 |
| By Dept (rows / credits) | CDS 105/315 · DAP 209/523 · Economics 121/371 · Entrepreneurship 102/208 · Finance 114/312 · HRM 58/142 · Humanities&Lang 377/814 · Marketing 81/210 · Media&Journalism 264/644 · Ops&Analytics 109/285 · Phys&Nat Sci 54/139 · Psych 102/290 · Social Sci 103/284 |
| Unique by Dept (courses/credits) | CDS 76/247 · DAP 108/289 · Econ 57/185 · Entrep 63/137 · Fin 39/96 · HRM 35/84 · H&L 128/314 · Mktg 39/97 · M&J 154/387 · O&A 59/146 · PNS 37/104 · Psych 31/92 · SocSci 83/242 |
| Faculty required (`ROUNDUP(credits/12)`) | total **383** (sum of per-dept roundups) |
| Faculty strength | total **204** |
| Distinct PF names | 318 (incl. `TBD`) |

For **engine-generated** cycles (not the baseline) exact equality is not expected — the parity report lists differences per `(batch, semester, course_code)` for human review.

---

## 10. Team split & dependency graph

| Member | Track | Phases | Primary tech |
|---|---|---|---|
| **A** | Data & Engine | **P1** Foundation · **P2** Demand & Copy-forward · **P3** Rust Sectioning & Validation | Postgres, Node, Rust |
| **B** | Workflow & Faculty | **P4** Planning Grid API · **P5** Access & Approval Workflow · **P6** Faculty Assignment & Feedback | Node/Express, Sequelize |
| **C** | Frontend & Reporting | **P7** Shell & Admin Console · **P8** Dean/HOD Interface · **P9** Summaries, Sufficiency, Export, Timetable feed | React/Chakra, exceljs |

```
P1 ──┬─► P2 ─► P3 ─────────────────────────────┐
     ├─► P4 ─► P5 ─► P6 ───────────────────────┤──► integration week (see §11)
     └─► P7 ─► P8 (needs P5+P6 contracts)      │
              └─► P9 (needs P2 baseline import + P6 data)
```
- **P1 is the only hard blocker. Target: 2–3 working days.** B and C start with the *API contracts in §12 + fixtures* so they never wait on A beyond P1.
- **File-conflict firewall:** P1 creates *stub* route files, stub pages and registration blocks. Each phase fills only its own stubs (listed in each doc's **Owns** section).

---

## 11. Integration week checklist (everyone)
1. Run baseline import (P2) → `GET /api/planning/cycles/:baselineId/parity` all green on §9.
2. Create real cycle AY 2027-28 → preflight → demand → copy-forward → sectioning → compare with baseline (diff report).
3. HOD (test user) fills 20 sections incl. PF/SF split; feedback chips show; submit → Dean returns → fix → approve → admin locks.
4. Export `.xlsx`, open in Excel, tab/column order identical to the original.
5. Run each Phase's acceptance checklist again on the merged branch.

---

## 12. API contract index (frozen at end of P1; changes need an OVERVIEW PR)

| Method & path | Phase | Notes |
|---|---|---|
| `GET/POST /cycles`, `GET/PATCH /cycles/:id`, `POST /cycles/:id/transition` | P1 | |
| `GET/PUT /cycles/:id/policies` · `GET/PUT /section-id-rules` · `GET/PUT /course-owners` | P1 | |
| `POST /cycles/:id/demand/preflight` · `POST /cycles/:id/demand/run` · `POST /cycles/:id/copy-forward/run` · `POST /import/xlsx` · `GET /jobs/:jobId` | P2 | |
| `POST /cycles/:id/sections/generate` · `POST /cycles/:id/validate` | P3 (via Node proxy) | |
| `GET /cycles/:id/offerings` · `GET /cycles/:id/sections` · `GET /cycles/:id/sections/unique` · `GET /offerings/:id` · `GET /sections/:pk/history` · `PATCH /sections/:pk` · `DELETE /sections/:pk` · `POST /sections/merge` · `POST /sections/:pk/unmerge` · `POST /sections/bulk-update` · `PATCH /offerings/:id` · `POST /offerings/:id/resplit` · `POST /offerings/:id/sections` · `POST /offerings/:id/reletter` | P4 | Planning Grid CRUD, capacity resplit, merge/unmerge, and history |
| `GET /me/scope` · `GET /cycles/:id/submissions` · `POST /cycles/:id/submissions/:departmentId/{submit|return|approve}` | P5 | |
| `GET /faculty/search` · `GET /faculty/:id/feedback-summary` · `PUT /sections/:pk/faculty` · `POST /sections/bulk-assign` · `GET/POST /faculty/aliases` · `GET /faculty/unlinked` | P6 | |
| `GET /cycles/:id/summary/{school|department|unique-courses|faculty-sufficiency|faculty-list|faculty-load}` · `GET /cycles/:id/export.xlsx` · `GET /cycles/:id/parity` · `GET /cycles/:id/timetable-feed` | P9 | |

Rust internal (never exposed to browser): `POST /v1/sectioning/plan`, `POST /v1/sectioning/apply`, `POST /v1/validate/cycle`, `GET /health` on `127.0.0.1:8088`.

---

## 13. Assumptions I made — **please confirm or correct** (each is switchable by config unless noted)

| # | Assumption | If wrong |
|---|---|---|
| Q1 | `Faculty Sufficiency` = `Strength − Required`. The Excel's column E is hard-coded and inconsistent with D−C. | Tell us the true rule; it's one function (`P9 §3.4`). |
| Q2 | "Second and fourth years" means **UG years 2, 3, 4** are demand-driven (major/minor); **Year 1, PG (PGB/PGC/PGPEI/MSC/PHD), and Foundation Core** are copy-forward. | Flip `config.demand_years` in cycle. |
| Q3 | Default sectioning = **fill to capacity, then rebalance the tail** (300 @40 → 40×6 + 30 + 30), with `min_tail_ratio=0.75`. | Switch `sectioning_strategy` to `EVEN`. |
| Q4 | If a course is reached as Core by some students and Elective by others in the same route (major), offering attribute = `Core`. | One function in P2. |
| Q5 | `SectionCoding` supplies the ordered letter list; if empty, generator `A…Z, AA…ZZ, AAA…` is used. | Phase 1 discovery shows the real rows. |
| Q6 | Dean/HOD identity is matched by **e-mail**: `User.email` ↔ `School.email_id` (Dean) / `Hod.email` (HOD). No new roles created. | P5 has a single resolver to change. |
| Q7 | Faculty Strength counts all `faculty` rows with `active` truthy per `department_id` (Excel counts all 204 incl. Adjunct). | `config.strength_filter`. |
| Q8 | Timetable project will consume a flat feed (P9 §3.6); no timetable tables now. | — |
