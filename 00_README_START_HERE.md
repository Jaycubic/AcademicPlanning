# Academic Planning Workflow v2 — START HERE

**Audience:** the IDE coding agent. **Repo layout** (from the uploaded code): backend `server/` (Express, Sequelize, BullMQ, ExcelJS, Rust sectioning service), frontend `Code/src/` (React 18, Chakra UI, react-router 6, vitest).
**Companion file:** `WORKFLOW_MIGRATIONS.sql` (all new tables/indexes/view). Phase 1 puts it in `server/db/migrations/workflow_v2/` split by the numbered blocks. One file per phase lives in `phases/`.

---
## 0. Rules for the IDE agent (read first)
1. **You have no database, backend or running system.** Write code, check syntax (`node --check <file>`, `npx vitest run <file>`), write unit tests with fakes, and **hand SQL to the user**. Never claim something "works against the DB". End every phase with a **"Handover to user"** block: SQL to run, URLs to click, queries to verify.
2. **Preserve CRLF line endings** in existing files (the repo uses `\r\n`). Do not reformat untouched code.
3. **Never `TRUNCATE`, never delete admin decisions.** The old populate job truncates `app.annexurestudentcourses`; the new flow is idempotent and decision-preserving (rule R3 below).
4. **New code goes in new files.** Touch existing files only where a phase names them. Don't refactor the other 15 `import*Controller.js` files.
5. Conventions to copy: response `{ data }` / error `{ message, code }`; mutations behind `requireAdmin`, reads behind `validateToken` + `attachScope`; audit through `service/planning/auditLogger.js` into `app.plan_audit_log`; long jobs through `queues/planningQueue.js` + a `workers/planning/<x>Handler.js` (auto-loaded by `registry.js`); frontend HTTP only through `Code/src/services/planning/http.js`; UI from `components/planning/*` (`PageShell`, `StatTile`, `DataTable`, `StatusChip`, `tokens.js`).
6. Register every new FE service URL in a backend route, or add it to `scripts/planning/contract.allow.json`; `npm run test:planning:contract` must stay green.
7. Tests use `node --test` (backend; add new test dirs to the `test` script in `server/package.json`) and `vitest` (frontend). Put pure logic in pure functions so they are testable without a DB.

### Business rules (apply everywhere)
- **R1 Core is never ruled out.** A row with `alloc_class='CORE'` cannot be removed, and a Core course cannot be DROPPED or FROZEN. Server rejects with `409 CORE_LOCKED`. The only admin action on a Core/Core negative-cross-list collision is **acknowledge** (keep both); to change it, edit the rule in the Cross-Listing stage.
- **R2 Electives are tagged, not allocated.** Engine writes `ELIGIBLE`. A student becomes `SELECTED` (sheet import) or `FORCED` (admin). Only `ALLOCATED`, `SELECTED`, `FORCED` count toward headcount.
- **R3 Decisions survive re-runs.** Any row an admin touched has `locked=true`; the allocation engine upserts around it. Course decisions (`plan_course_decision`) and capacity reviews live in their own tables so re-allocation never wipes them.
- **R4 Negative cross-listing** = a student must not hold two courses that appear in the same rule (`course_code` ↔ each `conflict_codes`). Enforced at allocation, at elective import and at force-allocate. Matching mirrors `specializationAuditingController.js`: rule applies if `major` matches the student's major/secondary major, or `minor` matches the student's minor, or both are blank (whole batch); pairs are main↔each replacement, not replacement↔replacement.
- **R5 Everything exports.** Every stage has `GET /api/planning/cycles/:id/stages/:key/export` returning an `.xlsx` (see Phase 2).
- **R6 Flexibility with guard rails.** Any completed stage can be **reopened** by an admin with a reason. Reopening marks downstream stages **stale** (banner, not auto-reset). The cycle is read-only once `LOCKED`.

### Assumptions to confirm with the user (defaults shown; all configurable in Phase 3)
| # | Assumption | Default |
|---|---|---|
| A1 | Which Annexure `attribute` values are mandatory (allocate) vs elective-like (tag) | Allocate: `Core`, `Capstone`, `Foundation Core`. Tag: `Elective`, `Liberal Education`, `Value Added Courses`, `Experiential Learning` |
| A2 | Annexure rows whose `category` is not `Major`/`Minor` (e.g. Foundation Core, Liberal Education Courses) | Allocated batch-wide (`source_type='BATCH_WIDE'`) to every active student of the batch |
| A3 | Undeclared-major students (workbook: only 7 of 853 UGLE2026 have a major) | They only receive batch-wide rows until a major is declared; Setup stage reports the count |
| A4 | Minimum credits per term (for "force allocate for low credits") | Not set → shortfall card hidden until the admin enters a value per program |
| A5 | Cohorts with no student rows (incoming intake, PG, MSc, PhD) | Admin sets `projected_headcount` (prefilled from the prior cycle) in Course Review |

---
## Target architecture
```
SETUP → CROSSLIST → ALLOCATION → COURSE_REVIEW → ELECTIVES → CAPACITY → SECTIONING → FACULTY → FINAL
(P3)    (P4,P5)     (P6,P7)      (P8)            (P9,P10)    (P11)      (P12 hand-off; existing engines)
```
- **New state:** `plan_stage_state` (stage machine), `plan_cross_listing_rule`, `plan_allocation(+_run)`, `plan_course_decision`, `plan_capacity_review`, `plan_elective_import/selection`, view `v_plan_course_headcount`.
- **Reused as-is:** `plan_cycle`, `plan_offering/section`, `plan_course_policy` (capacity source of truth), Rust sectioner, faculty workspace, dean review, `plan_audit_log`, job queue/socket.
- **Legacy kept untouched** until Phase 12: `annexurestudentcourses`, `AnnexureStudent.jsx`, cycles with `workflow_version=1` (cycle 6 keeps working).
- **Data volume:** ledger today ≈ 44k rows per AY; with elective tags expect ~100–150k per cycle. All allocation work is **set-based SQL** (`INSERT … SELECT`), never row-by-row JS, except negative-cross-list evaluation which runs in JS per student batch (≤2,000 students per chunk).

---

---
## Phase files
| # | File | Title |
|---|---|---|
| 1 | [phases/PHASE_01.md](phases/PHASE_01.md) | Schema, models, migrations |
| 2 | [phases/PHASE_02.md](phases/PHASE_02.md) | Stage engine, workflow shell, shared export & stats infrastructure |
| 3 | [phases/PHASE_03.md](phases/PHASE_03.md) | SETUP stage (scope, rules config, data readiness) |
| 4 | [phases/PHASE_04.md](phases/PHASE_04.md) | Negative cross-listing: rule library, snapshot, sheet import |
| 5 | [phases/PHASE_05.md](phases/PHASE_05.md) | CROSSLIST stage UI (review → add / remove → agree) |
| 6 | [phases/PHASE_06.md](phases/PHASE_06.md) | Allocation engine (Core allocated, Electives tagged, cross-list enforced) |
| 7 | [phases/PHASE_07.md](phases/PHASE_07.md) | ALLOCATION stage screen (the current allocation grid, kept plain) |
| 8 | [phases/PHASE_08.md](phases/PHASE_08.md) | COURSE_REVIEW stage (planning grid by course; drop / freeze; stats) |
| 9 | [phases/PHASE_09.md](phases/PHASE_09.md) | ELECTIVES stage (tag review, retain/drop/freeze, force allocate, low-enrolment) |
| 10 | [phases/PHASE_10.md](phases/PHASE_10.md) | ElectivesSelection import (Google Sheet tab + Excel fallback) |
| 11 | [phases/PHASE_11.md](phases/PHASE_11.md) | CAPACITY stage (reconcile every course, then freeze demand) |
| 12 | [phases/PHASE_12.md](phases/PHASE_12.md) | Hand-off to sectioning/faculty/final, hardening, clean-up, rollout |

Work strictly in order. Finish a phase (its *Done when* and *Handover to user*) before starting the next.

---
## Cross-phase reference
**Stage ↔ screens ↔ exports**
| Stage | Screen | Export sheets |
|---|---|---|
| SETUP | `SetupStage` | Scope, Readiness, Students per batch |
| CROSSLIST | `CrossListStage` | Active rules, Disabled/Removed, Changes vs master |
| ALLOCATION | `AllocationStage` (plain grid) | Allocated core, Elective tags, Conflicts, Students without rows |
| COURSE_REVIEW | `CourseReviewStage` (+stats) | Course summary, By batch, By department, Dropped & frozen, Batch totals |
| ELECTIVES | `ElectivesStage` | Elective courses, Selections, Forced, Needs re-selection, Credit shortfall, Student×elective |
| CAPACITY | `CapacityStage` (+stats) | Capacity plan, Drift, Over-capacity |
| SECTIONING→FINAL | existing grid / workspace / review / reports | existing exports |

**API surface added** (all under `/api/planning`): `stages`, `setup`, `crosslist`, `allocation`, `review`, `electives`, `electives/import`, `capacity`.
**Error codes:** `STAGE_NOT_OPEN`, `STAGE_BLOCKED`, `CYCLE_LOCKED`, `CORE_LOCKED`, `NEGATIVE_CONFLICT`, `SECTIONS_HAVE_FACULTY`, `IMPORT_HEADERS_MISSING`, `RUN_IN_PROGRESS`.
**Definition of done for every phase:** `node --check` on all touched backend files; `npm run test:planning` and `npm run test:planning:contract` green; vitest green for touched UI; a "Handover to user" note listing any SQL and how to verify.
