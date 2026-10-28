# 06 — Implementation Order, File Scope, and Gates

The agent should execute these tasks in order. Do not code the UI first and then invent a backend/data model to match it.

## Phase A — Establish exact baseline (no feature edits)

1. Use the supplied source archives/repository to inspect the listed React, Node, Rust and migration files in `01_SOURCE_MAP_AND_FILE_BY_FILE_CHANGES.md`.
2. Record current tests and commands available in the repository. Run tests/builds that can run without database secrets; record actual results and failures, not just test names.
3. Draw the existing route/stage flow and identify all references to `/course-electives/admin`, `ElectivesPortalAdmin`, `/admin/cycles`, `app.elective_portal_cycle`, and the visible `ELECTIVES` stage route.
4. Confirm the existing cycle config/batch source, allocation tag/status values, existing force/drop/release services and Capacity's upstream `ELECTIVES` stage dependency.
5. Deliver a short baseline summary before any schema/data changes.

**Gate A:** record the baseline and continue. Do not pause for routine owner confirmation; only stop if a concrete destructive-change ambiguity cannot be resolved safely from repository evidence.

## Phase B — Specify the cycle-attached domain/API contract

1. Define selection configuration/window keyed to existing `app.plan_cycle.id`, with validated target batches/students and terms.
2. Define window transitions: DRAFT -> PUBLISHED -> OPEN, optional PAUSED -> OPEN, and CLOSED; specify how scheduled times affect effective open status. Keep transitions in Rust domain/service, not client-only.
3. Define the student submission keys by existing planning cycle + student + normalized term/scope and how this maps to existing PlanAllocation statuses.
4. Define credit policy storage with separate program-level defaults (UG, BDes, PG, MSc) and admin count/group rules.
5. Define missing decision/drop resolution and force-allocation behavior.
6. Produce API request/response examples and migration plan including preservation of old submissions.

**Gate B:** write the contract into the implementation/change set and continue; report genuine unresolved external-policy facts as explicit runtime/config limits rather than inventing them.

## Phase C — Backend refactor without production access

1. Refactor Rust admin API to update/publish selection settings for a specific existing `plan_cycle`; remove user-facing cycle creation.
2. Refactor Rust student cycle listing/option/submission resolution to existing PlanCycle ID and target scope.
3. Keep MySQL identity source directly connected; no mirror. Preserve exact student ID values.
4. Reuse/reconcile existing Node planning drop/force/release methods so there is one owner for each state transition. Never duplicate decisions in the portal.
5. Draft a forward-safe database migration strategy. Do not run any migration or claim it was applied.
6. Add unit/domain tests with fixtures, and integration tests using local ephemeral/test Postgres/MySQL where available. If local DBs aren't available, run only tests that actually can run and document the limitation.

**Gate C:** backend contract tests pass where locally runnable, or exact blockers and commands/output are recorded. No production deployment. Continue to frontend integration regardless of unavailable production access.

## Phase D — Embed admin controls into Allocation

1. Refactor `ElectivesStage.jsx` into embedded reusable panel/component; preserve course/students/submissions/reselection/shortfall/force-allocation behavior.
2. Mount it from `AllocationStage.jsx` under a secondary “Student Elective Selection” tab/section.
3. Ensure all data comes from selected `cycle.id`, current cycle configuration, and existing `plan_allocation`; preload available batches/terms/students.
4. Remove the visible `ELECTIVES` stage route/navigation while preserving backend lifecycle compatibility needed for `CAPACITY`.
5. Remove `ElectivesPortalAdmin` from App routing/navigation. The old admin route must redirect into Allocation, not show the create-cycle form.
6. Preserve the public `/electives` student route, changing API identifiers/requests to use the existing planning cycle and term.
7. Run frontend build, tests and a route smoke test. Test switching planning cycles and confirm no stale state from prior cycles remains.

**Gate D:** capture/report the resulting UI route map and confirm there is no standalone “Create a draft cycle” screen and all elective admin actions (audience, publish, force allocation, elective drop, re-selection) happen inside Allocation.

## Phase E — End-to-end correctness and workflow regression

1. Check new choices are committed as `SELECTED` on the exact underlying `plan_allocation` row.
2. Check deselection returns an eligible unlocked row to `ELIGIBLE`; forced rows remain protected.
3. Check dropped course immediately disappears, affected records are invalidated safely, audit history remains, and Needs Re-selection updates.
4. Check the existing Planning sequence can reach Capacity and Sectioning with internal `ELECTIVES` dependency satisfied without navigating to a separate Electives screen.
5. Check the existing spreadsheet import, course review and force allocation flows still work independently.
6. Exercise concurrent same-student submissions, two changes to the same selection, publish/pause/drop racing with submission, and duplicate requests.
7. Exercise student login, email OTP, session expiry, no-store, token and request limits.
8. Run responsive checks for iOS Safari, Android Chrome, desktop browsers, keyboard navigation and slow/mobile network loading.

**Gate E:** tests and manual QA report reviewed. No production claim based on local fixtures.

## Phase F — Operational release plan (not executed here)

The coding agent has no production/staging access. Deliver, but do not execute, an operator checklist for:
- authorized backup and migration review;
- preflight checks and schema-diff verification;
- rollout order for Rust API, Node proxy and React bundle;
- backward-compatibility window and rollback plan;
- service resource/connection pool and health checks;
- observability, failure alerts and privacy-safe logs;
- controlled pilot for a small target batch before broader publication.

## Final output required from the agent

- file-by-file changed-file list and rationale;
- schema/model/API diagrams or concise contracts;
- migration and backfill scripts (not executed);
- unit/integration/UI test results with command output summaries;
- before/after route map;
- proof that the standalone admin cycle creator and visible Electives stage are gone;
- proof that the student's option source is existing `plan_allocation`/course decisions;
- explicit known limitations and unexecuted deployment checks.
