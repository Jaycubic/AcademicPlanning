# 06 — Implementation Order, File Scope, and Gates

The agent should execute these tasks in order. Do not code the UI first and then invent a backend/data model to match it.

## Phase A — Establish exact baseline (no feature edits)

1. Use the supplied source archives/repository to inspect the listed React, Node, Rust and migration files in `01_SOURCE_MAP_AND_FILE_BY_FILE_CHANGES.md`.
2. Inspect how academic terms are currently represented across the stack:
   - database/model mapping: `PlanAllocation.semester_norm`, `PlanAllocation.semester`, and `term` column conventions;
   - cycle configuration: `plan_cycle.config.allocation.batches` and `minTermCredits` per program/major;
   - term derivation: how `electiveService.js` derives available terms via `PlanAllocation.findAll({ attributes: ['semester_norm'] })`.
3. Record current tests and commands available in the repository. Run tests/builds that can run without database secrets; record actual results and failures, not just test names.
4. Draw the existing route/stage flow and identify all references to `/course-electives/admin`, `ElectivesPortalAdmin`, `/admin/cycles`, `app.elective_portal_cycle`, and the visible `ELECTIVES` stage route.
5. Confirm the existing cycle config/batch source, allocation tag/status values, existing force/drop/release services and Capacity's upstream `ELECTIVES` stage dependency.
6. Deliver a short baseline summary before any schema/data changes.

**Gate A:** record the baseline (including exact term conventions) and continue. Do not pause for routine owner confirmation; only stop if a concrete destructive-change ambiguity cannot be resolved safely from repository evidence.

## Phase B — Specify the cycle-attached domain/API contract

1. Define selection configuration/window keyed to existing `app.plan_cycle.id`, with validated target batches, explicit target students, and `target_terms text[]` (preloaded from `app.plan_allocation.semester_norm`).
2. Define window transitions: DRAFT -> PUBLISHED -> OPEN, optional PAUSED -> OPEN, and CLOSED; specify how scheduled times affect effective open status. Keep transitions in Rust domain/service, not client-only.
3. Define the student submission keys strictly scoped by `(planning_cycle_id, student_id, term/semester_norm)` to guarantee clean isolation in multi-term cycles and map cleanly to existing `PlanAllocation` statuses.
4. Define credit policy storage with separate program-level defaults (UG, BDes, PG, MSc) and enforce strict per-term evaluation (18 minimum term credits evaluated independently per term, with zero cross-term pooling).
5. Define term-scoped course drop resolution (keyed by `planning_cycle_id, batch, term/semester_norm, course_code`) and term-scoped force-allocation behavior.
6. Produce API request/response examples and migration plan including preservation of old submissions. Explicitly specify the term-scoped student endpoints:
   - `GET /student/planning-cycles/{planningCycleId}/terms/{semesterNorm}/options`
   - `GET /student/planning-cycles/{planningCycleId}/terms/{semesterNorm}/selection`
   - `PUT /student/planning-cycles/{planningCycleId}/terms/{semesterNorm}/draft`
   - `POST /student/planning-cycles/{planningCycleId}/terms/{semesterNorm}/submit`

**Gate B:** write the contract into the implementation/change set and continue; ensure all contracts enforce per-term isolation, distinct term submissions, and per-term credit rules; report genuine unresolved external-policy facts as explicit runtime/config limits rather than inventing them.

## Phase C — Backend refactor without production access

1. Refactor Rust admin API to update/publish selection settings for a specific existing `plan_cycle`; persist `target_terms` and validate that targeted terms belong to the cycle's actual allocation rows; remove user-facing cycle creation.
2. Refactor Rust student cycle listing/option/submission resolution to existing PlanCycle ID, target scope, and requested term (`semester_norm`):
   - verify authenticated student belongs to target audience and targeted terms;
   - query options strictly where `cycle_id = plan_cycle.id AND semester_norm = requested_term`;
   - compute core credits, selected credits, and credit shortfalls strictly for the requested term;
   - commit draft/submit transactions against `(cycle_id, student_id, semester_norm)`.
3. Keep MySQL identity source directly connected; no mirror. Preserve exact student ID values.
4. Reuse/reconcile existing Node planning drop/force/release methods so there is one owner for each state transition, ensuring mutations accept and validate the `term` / `semester_norm` parameter. Never duplicate decisions in the portal.
5. Draft a forward-safe database migration strategy. Do not run any migration or claim it was applied.
6. Add unit/domain tests with fixtures, and integration tests using local ephemeral/test Postgres/MySQL where available. Include multi-term fixtures (e.g. students with courses across Term 1 and Term 2). If local DBs aren't available, run only tests that actually can run and document the limitation.

**Gate C:** backend contract tests pass where locally runnable, verifying term-level query isolation and preventing cross-term state leakage, or exact blockers and commands/output are recorded. No production deployment. Continue to frontend integration regardless of unavailable production access.

## Phase D — Embed admin controls into Allocation

1. Refactor `ElectivesStage.jsx` into embedded reusable panel/component (`ElectiveSelectionPanel.jsx`); preserve course/students/submissions/reselection/shortfall/force-allocation behavior.
2. Mount it from `AllocationStage.jsx` under a secondary “Student Elective Selection” tab/section.
3. Ensure all data comes from selected `cycle.id`, current cycle configuration, and existing `plan_allocation`; preload available batches, available terms (`availableTerms` from `semester_norm`), and students.
4. Support full term selection in the admin audience configuration (`target_terms`), allowing multi-select of targeted terms. Filter courses, student lists, submissions, shortfall reports, and re-selection queues by term.
5. Remove the visible `ELECTIVES` stage route/navigation while preserving backend lifecycle compatibility needed for `CAPACITY`.
6. Remove `ElectivesPortalAdmin` from App routing/navigation. The old admin route must redirect into Allocation, not show the create-cycle form.
7. Preserve the public `/electives` student route, changing API identifiers/requests to use the existing planning cycle and term:
   - display a clean term switcher / tab bar when the cycle targets multiple terms;
   - query `/terms/{semesterNorm}/options` for the active term;
   - display term-specific core credits, selected credits, and shortfall indicator.
8. Run frontend build, tests and a route smoke test. Test switching planning cycles and switching terms, confirming no stale state remains.

**Gate D:** capture/report the resulting UI route map and confirm there is no standalone “Create a draft cycle” screen; confirm all elective admin actions (audience, target terms, publish, force allocation, elective drop, re-selection) happen inside Allocation; verify student portal displays clear term-scoped options and credits.

## Phase E — End-to-end correctness and workflow regression

1. Check new choices are committed as `SELECTED` on the exact underlying `plan_allocation` row matching cycle, student, and term.
2. Check deselection returns an eligible unlocked row to `ELIGIBLE` for that term; forced rows remain protected.
3. Check dropped course immediately disappears in the affected term, affected records for that term are invalidated safely (`REMOVED`), audit history remains, and Needs Re-selection queue updates tagged by term.
4. Check multi-term credit isolation:
   - student with 18 credits in Term 1 and 15 credits in Term 2 shows shortfall strictly in Term 2;
   - submitting choices in Term 1 does not alter or lock choices in Term 2.
5. Check the existing Planning sequence can reach Capacity and Sectioning with internal `ELECTIVES` dependency satisfied without navigating to a separate Electives screen.
6. Check the existing spreadsheet import, course review and force allocation flows still work independently per term.
7. Exercise concurrent same-student submissions, including parallel requests for two different terms, publish/pause/drop racing with submission, and duplicate requests.
8. Exercise student login, email OTP, session expiry, no-store, token and request limits.
9. Run responsive checks for iOS Safari, Android Chrome, desktop browsers, keyboard navigation and slow/mobile network loading across term tabs.

**Gate E:** tests and manual QA report reviewed with multi-term validation documented. No production claim based on local fixtures.

## Phase F — Operational release plan (not executed here)

The coding agent has no production/staging access. Deliver, but do not execute, an operator checklist for:
- authorized backup and migration review (including `target_terms` column addition);
- preflight checks and schema-diff verification;
- rollout order for Rust API, Node proxy and React bundle;
- backward-compatibility window and rollback plan;
- service resource/connection pool and health checks;
- observability, failure alerts and privacy-safe logs;
- controlled pilot for a small target batch and single term before broader multi-term publication.

## Final output required from the agent

- file-by-file changed-file list and rationale;
- schema/model/API diagrams or concise contracts emphasizing cycle attachment and term scoping;
- migration and backfill scripts (not executed);
- unit/integration/UI test results with command output summaries covering multi-term cases;
- before/after route map;
- proof that the standalone admin cycle creator and visible Electives stage are gone;
- proof that the student's option source is existing `plan_allocation`/course decisions filtered by term;
- explicit known limitations and unexecuted deployment checks.
