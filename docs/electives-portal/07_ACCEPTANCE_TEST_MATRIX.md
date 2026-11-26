# 07 — Acceptance Test Matrix

These are completion criteria, not claims that tests have already passed.

## A. Workflow / screen placement

| ID | Scenario | Expected result |
|---|---|---|
| UI-01 | Open Planning > Allocate for a selected existing planning cycle | The Allocation screen contains the Student Elective Selection subpanel. No new planning cycle form appears. |
| UI-02 | Open old `/course-electives/admin` URL | Redirects to Planning > Allocate and opens/links to the embedded panel; no “Create a draft cycle” page. |
| UI-03 | Inspect Planning stage navigation | Electives is not a separate visible workflow destination. Internal backend `ELECTIVES` gate remains compatible with Capacity. |
| UI-04 | Open a newly created normal planning cycle | The selection panel is available automatically; default batch choices come from that cycle's configured allocation scope. |
| UI-05 | Switch selected planning cycle with panel open | All stats, config and list rows refresh to new cycle; no previous cycle rows or selected IDs remain in state. |
| UI-06 | Allocation has not run or there are no ELECTIVE/ELIGIBLE rows | UI shows an actionable no-data state and does not offer publishing against an empty/foreign catalog. |

## B. Admin scope and publish

| ID | Scenario | Expected result |
|---|---|---|
| ADM-01 | Configure audience for a single existing batch | Batch is selected from current cycle configuration; no batch text needed to create a cycle. |
| ADM-02 | Configure multiple batches | All must be inside `cycle.config.allocation.batches`; preview count is server-calculated. |
| ADM-03 | Target specific students | Each student resolves against the canonical ID/profile and has relevant allocation rows for the current cycle/term; invalid target is rejected and surfaced. |
| ADM-04 | Admin supplies another planning cycle ID in body/path mismatch | Server rejects mismatch; UI cannot override cycle context. |
| ADM-05 | Publish before required preflight | Publish is rejected with specific blockers: invalid audience, missing decision, absent tags, invalid dates/policy or blocked cycle/workflow state. |
| ADM-06 | Open time is in future / close time passed / window paused | Student cannot change selection; API response and UI state agree. |
| ADM-07 | Change policy after publication | Policy revision/audit behavior is enforced; no silent mutation of a policy revision already used by submissions. |

## C. Option eligibility and academic data

| ID | Scenario | Expected result |
|---|---|---|
| OPT-01 | `ELECTIVE + ELIGIBLE + explicit ACTIVE` in current cycle/target | Option is visible to only the matching targeted student. |
| OPT-02 | Allocation status is `SELECTED` | Shown only as that student's saved choice; not counted as a new eligible option. |
| OPT-03 | `CORE + ELIGIBLE` | Not offered as an elective. |
| OPT-04 | Course is `DROPPED` | Immediately absent from available options and rejected if submitted from a stale client screen. |
| OPT-05 | Course decision is missing | Option is excluded and produces an administrator-visible resolution issue. |
| OPT-06 | Course decision has legacy `FROZEN` value | Portal does not implement FROZEN behavior; treat as unresolved/unsupported and never expose as approved active option. No legacy global schema rewrite. |
| OPT-07 | Course credits are blank, non-numeric, negative or invalid | Option is not selectable; data-quality issue is shown to an administrator. |
| OPT-08 | Wrong batch, semester, department or planning cycle | Option is filtered out even if the client sends its code manually. |
| OPT-09 | Department filtering | Uses `department`, not `area`, unless an explicit approved source contract says otherwise. |

## D. Student selection and credits

| ID | Scenario | Expected result |
|---|---|---|
| SEL-01 | Student with valid identity/profile opens `/electives` | Available published window(s) are derived from their existing planning allocation; no standalone portal cycle identity is required. |
| SEL-02 | Student ID does not exist or cannot be matched | Login is rejected with an appropriate safe message; no fallback to `student_master`. |
| SEL-03 | Student submits an option no longer eligible | Transaction rejects stale option and leaves current saved selection consistent. |
| SEL-04 | Student saves selection twice with same idempotency key and payload | No duplicate allocation/submission; same logical result is returned. |
| SEL-05 | Same idempotency key reused with different payload | Request is rejected. |
| SEL-06 | Student changes selection before close time | Old valid unlocked selected row returns to `ELIGIBLE`; new chosen row transitions to `SELECTED`; transaction commits both or neither. |
| SEL-07 | Student attempts change after deadline or paused/closed window | Reject without changing allocation rows. |
| SEL-08 | Core 15 credits + one 3-credit elective | Projected total is 18; calculation uses actual credits and correct term. |
| SEL-09 | Core 15 credits + optional elective of 2 credits | Projected total is 17 and the policy shows a one-credit shortfall if the configured rule requires 18. |
| SEL-10 | Student already has 18+ base credits | Don't force an extra elective solely to hit the 18-credit floor; obey configured group/count rules independently. |
| SEL-11 | Candidate credits are 2, 3, 4 or other supported positive values | Credits are calculated from rows; no assumption that every course is worth 3. |
| SEL-12 | Student has mixed selected courses across terms | Credits and limits are computed separately by normalized semester as configured. |
| SEL-13 | Different program levels have different policy values | UG/BDES/PG/MSC settings resolve separately; adjusting one level does not change another. |

## E. Dropped course, force allocation and downstream state

| ID | Scenario | Expected result |
|---|---|---|
| DROP-01 | Course is dropped through existing course-decision flow | Same `plan_course_decision` source changes; no portal-only drop flag. |
| DROP-02 | Several students had selected the dropped course | Option disappears; affected rows are invalidated in a consistent transaction/job; history remains; Needs Re-selection shows affected students. |
| DROP-03 | Drop and submission happen concurrently | One serially consistent outcome; no dropped course is newly selected after the drop commits. |
| DROP-04 | Student chooses a replacement while window open | Replacement is validated, stored in `plan_allocation`, and credit/reselection totals refresh. |
| FORCE-01 | Admin force-allocates to specific students/batch | Existing `FORCED` semantics, reason and audit persist; skipped/failed students are listed. |
| FORCE-02 | Student attempts to unselect an admin-forced locked choice | Student action cannot silently clear the forced assignment. |
| FLOW-01 | Complete elective subworkflow and open Capacity | Existing internal `ELECTIVES` upstream dependency is satisfied without a standalone Electives screen. |
| FLOW-02 | Normal Course Review drop/reactivate flow | Existing behavior remains and the embedded elective panel reflects the same decision state. |
| FLOW-03 | Existing import service is used | Import preview/commit still works; no portal refactor corrupts `PlanElectiveImport`/`PlanElectiveSelection`. |

## F. Database migration and service contracts

| ID | Scenario | Expected result |
|---|---|---|
| DB-01 | Schema has no portal selection config yet | Reviewed migration creates config anchored to existing `plan_cycle.id`; no separate admin-created Planning cycle. |
| DB-02 | Legacy portal cycle records may exist | Backfill/compatibility path preserves references, submission histories, audit rows and current plan allocations; no destructive deletion. |
| DB-03 | Existing migration status unknown | Agent does not claim migration applied/unapplied and does not run it on production. |
| API-01 | Admin modifies config | Node admin gate, signed staff assertion, Rust authorization and cycle scope all enforced. |
| API-02 | Public student calls admin endpoint | Rejected by Node and Rust service. |
| API-03 | Rust MySQL identity read unavailable | Safe user-facing error; no identity mirror or `student_master` fallback. Existing session behavior follows documented auth policy. |
| API-04 | Node proxy is unavailable / timeout / missing internal key | Safe 503 and request ID; no success toast, no partial successful commit. |
| API-05 | Rust starts | It does not execute SQL migrations automatically. |

## G. Build, performance, responsiveness and observability

- Frontend production build passes.
- Relevant React unit tests pass.
- Rust unit/domain tests pass; integration tests are run where a local test database is available.
- Node route/service tests cover publish, drop, force, and cycle scoping.
- Load/soak testing uses only a test environment and realistic scale; no unapproved load against production.
- iOS Safari, Android Chrome and desktop test the student login, OTP, save, submit, refresh and logout flows.
- UI distinguishes loading, empty, stale, blocked, rejected, committed and partial-resolution states.
- Logs contain request/correlation IDs and state changes but never OTPs, session tokens or unnecessary student PII.
- Release runbook documents migration operator, backup, verification, rollout order and rollback.
