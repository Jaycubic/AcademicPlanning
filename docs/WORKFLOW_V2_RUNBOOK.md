# Academic Planning Workflow V2 — Administrator Runbook

## 1. Overview & Architecture

Workflow V2 is a deterministic, stage-gated academic planning engine designed to run end-to-end without mutating or reading global database state (`app.annexurestudentcourses`).

All student demand, elective selections, and course allocations are scoped per cycle inside `app.plan_allocation`. Stages operate with optimistic concurrency control, upstream version tracking, and audit logging with unique `change_set_id`s.

```
[1. SETUP] ───> [2. CROSSLIST] ───> [3. ALLOCATION] ───> [4. COURSE REVIEW]
                                                                │
                                                                ▼
[7. SECTIONING] <─── [6. CAPACITY] <─── [5. ELECTIVES] <────────┘
      │
      ▼
[8. FACULTY] ───> [9. FINAL LOCK]
```

---

## 2. Stage-by-Stage Administrator Walkthrough

### Stage 1: Setup & Scope (`SETUP`)
- **Purpose:** Configure academic year cohorts, target batches, attribute requirements, and verify readiness.
- **Actions:**
  1. Define target academic year (e.g. `AY 2027-28`).
  2. Select eligible cohorts (e.g. `UGLE2024`, `UGLE2025`, `UGLE2026`, `BDES2024`, etc.).
  3. Configure mandatory vs optional attribute rules (Major, Minor, Secondary Major).
  4. Run setup readiness preflight checks.
- **Export:** Setup Summary Workbook (`SETUP_SUMMARY.xlsx`).

---

### Stage 2: Negative Cross-Listing (`CROSSLIST`)
- **Purpose:** Define and enforce mutually exclusive course pairs across tracks, departments, and curricula.
- **Actions:**
  1. Review negative cross-listing rule catalog.
  2. Add new course conflict pairs (e.g., `CS101` vs `CS102` or track equivalents).
  3. Set conflict severity: `HARD_BLOCK` (student cannot take both) vs `SOFT_WARNING` (requires administrative override).
- **Export:** Cross-Listing Rule Catalog (`CROSSLIST_RULES.xlsx`).

---

### Stage 3: Core Allocation & Elective Tagging (`ALLOCATION`)
- **Purpose:** Execute deterministic set-based student allocations for mandatory Core courses and tag students with eligible Electives.
- **Actions:**
  1. Launch `ALLOCATION_RUN`.
  2. Concurrency check ensures only one run executes per cycle (backed by `pg_try_advisory_xact_lock`).
  3. Negative cross-listing enforcement flags conflicts and blocks non-eligible combinations.
  4. Review cohort completion metrics and orphan detection.
- **Export:** Course Allocation Ledger (`ALLOCATION_LEDGER.xlsx`).

---

### Stage 4: Course Review (`COURSE_REVIEW`)
- **Purpose:** Departmental and Dean-level review of course offerings, headcounts, drop/freeze decisions, and enrollment projections.
- **Actions:**
  1. Department heads and Deans review cohort headcount derived from `app.v_plan_course_headcount`.
  2. Mark under-enrolled or discontinued courses as `DROPPED` or `FROZEN` with mandatory reason codes (`FACULTY_DISCUSSION`, `LOW_ENROLMENT`, `CURRICULUM`, `NO_FACULTY`).
  3. Input projected headcounts for cohorts without student registration rows (incoming intake, PG).
- **Export:** Course Review & Decisions Matrix (`COURSE_REVIEW.xlsx`).

---

### Stage 5: Electives Selection (`ELECTIVES`)
- **Purpose:** Process student elective choices, resolve waitlists, balance class sizes, and enforce forced seat assignments.
- **Actions:**
  1. Review student elective selections against policy caps.
  2. Apply forced seat allocations or rebalance students across available elective buckets.
  3. Acknowledge or resolve lingering cross-listing conflicts.
- **Export:** Elective Demand Roster (`ELECTIVES_ROSTER.xlsx`).

---

### Stage 6: Capacity Planning (`CAPACITY`)
- **Purpose:** Reconcile class sizes, set section policy caps, resolve course ownership, and freeze demand for sectioning.
- **Actions:**
  1. Verify course capacity policies (`default_capacity = 40`, `min_tail_ratio = 0.75`).
  2. Reconcile drift between live headcounts and projected numbers.
  3. Execute **Freeze Demand** (`freezeDemand`): creates or updates `PlanOffering` rows with `source = 'DEMAND'`, resolved capacities, and resolved department ownership.
- **Export:** Frozen Capacity & Offering Summary (`CAPACITY_FREEZE.xlsx`).

---

### Stage 7: Section Calculation & Planning Grid (`SECTIONING`)
- **Purpose:** Calculate section counts and balanced capacities via the stateless Rust sectioning microservice, format section IDs, and allow manual grid adjustments.
- **Actions:**
  1. Run stateless sectioning generation (`POST /api/planning/cycles/:id/generate`).
  2. Only `source = 'DEMAND'` offerings are sent to Rust; `COPY_FORWARD` offerings are preserved without section overwriting.
  3. Section IDs format cleanly: `UGSEM`, `UGTERM`, `PGTERM`, `PGPEIT`, `MSCSEM`, `PHDSEM` with letters (`A`, `B`, `C`) only when sections > 1.
  4. Open Planning Grid (`/planning/grid?cycle=:id`) or Workspace (`/planning/workspace?cycle=:id`) for manual overrides.
- **Export:** Section Master Sheet (`SECTIONS_MASTER.xlsx`).

---

### Stage 8: Faculty Assignment (`FACULTY`)
- **Purpose:** Assign faculty members to individual sections and balance departmental teaching workloads.
- **Actions:**
  1. Assign instructors to sections via `/planning/workspace`.
  2. Department heads review workload reports against credits-per-faculty limits (e.g. 12 credits).
  3. Department heads submit plans; Dean reviews and signs off (`plan_submission.status = 'APPROVED'`).
- **Export:** Faculty Workload Distribution (`FACULTY_WORKLOAD.xlsx`).

---

### Stage 9: Final Review & Baseline Lock (`FINAL`)
- **Purpose:** Complete cycle validation, lock the cycle into baseline, and generate executive reports.
- **Actions:**
  1. Validate all offerings have active sections, faculty assignments, and approved submissions.
  2. Click **Lock Cycle as Baseline** (`POST /api/planning/cycles/:id/lock`).
  3. Cycle status transitions to `LOCKED` with `is_baseline = true` (strictly read-only).
- **Export:** Complete Academic Plan Workbook (`ACADEMIC_PLAN_FULL.xlsx`).

---

## 3. Reopening Rules & Upstream Invalidation

Stages are strictly tracked with integer `data_version` and snapshot map `upstream_versions`:

1. **Reopening a Stage:**
   - Any stage can be reopened by an administrator with a mandatory audit reason:
     `POST /api/planning/cycles/:id/stages/:key/reopen`
   - Reopening bumps `data_version` of that stage by 1.
2. **Stale Detection (`is_stale`):**
   - Downstream stages detect staleness automatically when `current_upstream_version > captured_upstream_version`.
   - The Stepper UI flags downstream stages with an amber warning badge: `STALE DATA (UPSTREAM REOPENED)`.
   - Administrators must revisit or re-complete downstream stages to recapture fresh versions.
3. **Downstream Gating (`stageGuard`):**
   - All mutations in Stages 7, 8, and 9 are gated by `assertCapacityCompleted(cycleId)` and remain read-only until Stage 6 (`CAPACITY`) is marked `COMPLETED`.

---

## 4. Performance & Recommended Database Indexes

To confirm query performance across millions of student rows and ledger records, run `EXPLAIN ANALYZE` on these critical paths. If slow sequential scans are observed, execute the recommended indexes:

```sql
-- 1. Accelerate headcount view and student allocation queries
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_plan_alloc_cycle_batch_course
  ON app.plan_allocation(cycle_id, batch, course_code)
  INCLUDE (student_id, status, source_type);

-- 2. Accelerate review decisions and capacity lookup
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_plan_decision_cycle_batch_course
  ON app.plan_course_decision(cycle_id, batch, semester_norm, course_code);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_plan_cap_review_cycle_batch_course
  ON app.plan_capacity_review(cycle_id, batch, semester_norm, course_code);

-- 3. Accelerate sectioning foreign key checks
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_plan_section_cycle_offering
  ON app.plan_section(cycle_id, offering_id, status);

-- 4. Accelerate audit query lookups
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_plan_audit_cycle_changeset
  ON app.plan_audit_log(cycle_id, change_set_id);
```

---

## 5. Rollout Checklist

1. **Deploy Codebase:**
   - Verify Node.js backend routes and React frontend components build with 0 errors.
   - Confirm legacy cycle (Cycle 6 / v1) functions identically without touching `app.annexurestudentcourses`.
2. **Execute Workflow V2 Migrations:**
   - Apply SQL migrations `001_workflow_stages.sql` through `007_audit_log.sql` in `server/db/migrations/workflow_v2/`.
3. **Initialize New Cycle:**
   - Create a new cycle for `AY 2027-28` with `workflow_version = 2`.
   - Prior cycle auto-suggestion links the appropriate prior cycle ID.
4. **Walk Workflow Stages:**
   - Walk through `SETUP` -> `CROSSLIST` -> `ALLOCATION` -> `COURSE_REVIEW` -> `ELECTIVES` -> `CAPACITY`.
   - Click `Freeze Demand` in Stage 6.
5. **Verify Reconciled Demand:**
   - Export `CAPACITY_FREEZE.xlsx` and verify against the academic golden workbook.
6. **Hand-off to Sectioning:**
   - Run section calculation and verify section counts and letter formatting.
   - Proceed through `FACULTY` assignment to `FINAL` baseline lock.
