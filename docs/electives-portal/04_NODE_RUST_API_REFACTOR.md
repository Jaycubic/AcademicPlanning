# 04 — Node Proxy and Rust API Refactor

## 1. Responsibility boundary

- **React**: render the Allocation subpanel and the public student `/electives` UI.
- **Node/Express**: enforce existing application auth/admin boundary, rate limits, request limits, proxy to Rust and relay structured responses. It must not become a second eligibility/credit-policy engine.
- **Rust Electives service**: authenticated student identity lookup through MySQL; planning cycle/config lookups, option calculation, credit policy, publication state, submission transactions, idempotency and audit.
- **Existing Node Planning services**: continue to own existing allocation run, force allocation, release, course decision/drop and established planning report behavior unless a reviewed refactor assigns a single safe owner. Reuse these operations instead of implementing duplicate semantics.
- **PostgreSQL**: same database and planning allocation tables used by the existing system.

## 2. Existing Node proxy to preserve

`server/server/routes/electivesPortalRoutes.js` currently:
- proxies auth under `/auth`, student under `/student`, admin under `/admin`;
- applies Node `validateToken` + `requireAdmin` to admin;
- uses a short-lived signed staff assertion;
- requires internal key config;
- has body-size and timeout limits;
- uses `/api/electives-portal/v1` mounted from `server/server/app.js`.

Keep these controls. Do not add an unauthenticated admin-config route.

## 3. Remove the separate create-cycle API

Current incorrect contract:

- `GET /admin/cycles`
- `POST /admin/cycles` (creates a distinct portal UUID object)
- `POST /admin/cycles/{id}/publish|pause|resume|close`

The `POST /admin/cycles` workflow must be retired. The replacement API operates on a known existing planning cycle. Suggested resource style (exact naming can adapt to repo conventions):

- `GET /admin/planning-cycles/{planningCycleId}/elective-selection` — get this cycle's config, current tags/students/terms and publish status.
- `PUT /admin/planning-cycles/{planningCycleId}/elective-selection` — update selection-window dates, audience scope, min-credit/count/group settings; validate against the selected cycle.
- `POST /admin/planning-cycles/{planningCycleId}/elective-selection/publish` — publish only after server-side preflight.
- `POST /admin/planning-cycles/{planningCycleId}/elective-selection/pause`.
- `POST /admin/planning-cycles/{planningCycleId}/elective-selection/resume`.
- `POST /admin/planning-cycles/{planningCycleId}/elective-selection/close`.
- `GET /admin/planning-cycles/{planningCycleId}/elective-selection/preview` — return exact target counts, eligible options, missing-decision issues, credit shortfalls and existing selections.
- `GET /admin/planning-cycles/{planningCycleId}/elective-selection/reselection` — affected students after course drop.
- `POST /admin/planning-cycles/{planningCycleId}/elective-selection/reselection/{studentId}/notify` only if an existing approved notification mechanism can support it; otherwise implement a UI-visible queue first, not a speculative email sender.

Student API style:
- `GET /student/selection-windows` — list only published/open windows whose planning-cycle allocations and audience include the authenticated student.
- `GET /student/planning-cycles/{planningCycleId}/terms/{semesterNorm}/options`.
- `GET /student/planning-cycles/{planningCycleId}/terms/{semesterNorm}/selection`.
- `PUT /student/planning-cycles/{planningCycleId}/terms/{semesterNorm}/draft`.
- `POST /student/planning-cycles/{planningCycleId}/terms/{semesterNorm}/submit`.

A subordinate window ID may be retained internally for audit/versioning, but it must not require a student-facing or admin-created second cycle identity. Include the existing planning cycle ID and term in authorization, database keys and idempotency scope.

## 4. Rust `admin.rs`

Current `create_cycle`:
- validates a `planningCycleId` and academic year;
- inserts a UUID row into `app.elective_portal_cycle`;
- inserts a policy row;
- snapshots `ELIGIBLE`/`SELECTED` course candidates for one batch/term.

Replace with configuration mutation against the existing `plan_cycle`. The selected cycle is read-only context. Derive academic year from the existing record. Derive scope batches from `config.allocation.batches`, term(s) and candidate courses from `plan_allocation`. Save a target scope that can select one/multiple existing batches and/or particular students. Do not let the request specify an arbitrary academic year to create a new portal cycle.

Publication must have a server preflight: existing cycle exists, cycle is editable, required allocation exists, audience is within configured scope, dates/policy valid, current course decisions explicit, and options available. Use current `plan_course_decision` + `plan_allocation` joins at publish time; a snapshot may be used for change history but is not authoritative for live eligibility.

## 5. Rust `student.rs`

The current student flow returns portal-cycle UUIDs and uses `app.elective_portal_cycle` to resolve policy/window/batch/semester. Refactor this resolver around existing `plan_cycle.id`, cycle-configured audience and semester selection context.

Retain the good existing mechanics where they fit:
- session validation and same-origin checks;
- no-store responses;
- idempotency key/request hash;
- explicit transaction with isolation/locking;
- re-load profile and validate the target cycle/scope at submission time;
- validate every requested code against live options in the transaction;
- update existing `app.plan_allocation` rows to reflect current selection;
- maintain submission revision/history/audit.

Do not trust an `options` payload from the client, a previously loaded snapshot, or hidden form fields as proof of eligibility. Recompute the accepted set in the commit transaction.

## 6. Allocation state transition contract

Student saving a new selection:

- eligible selected elective row: `ELIGIBLE -> SELECTED`.
- removed from student's active selection while still eligible and unlocked: `SELECTED -> ELIGIBLE`.
- admin forced allocation: keep the existing planning service's `FORCED` semantics; student cannot silently unforce it.
- dropped course: decision becomes `DROPPED` through the existing approved course-decision path, option becomes unavailable, affected selection is invalidated through a consistent transaction/workflow and retained in history.
- no matching decision: option excluded and admin resolution issue recorded.

Do not overwrite `FORCED` as if it were a student `SELECTED` choice. The API must distinguish student choice from admin-forced allocation.

## 7. Rust ↔ Node ↔ React integration

- Admin panel uses the selected `cycle.id` already supplied by AllocationStage.
- Every admin call includes that existing planning cycle ID.
- React may optimistic-update the view only if it can roll back safely; a successful allocation/submission/publish notification must wait for server acknowledgement.
- After a mutation, invalidate/refetch existing allocation, elective stats, course review/capacity summaries using the established planning query path.
- API errors return safe, actionable messages; internal IDs/secrets/stack traces are not sent to students.
- Retain body limits, timeout handling, request IDs, rate limits and structured logs; don't log OTP values, session tokens, email addresses unnecessarily, or raw student data.

## 8. Migration and backwards compatibility

No production DB access is available. The service must not run a migration at startup. The agent must provide a reviewed migration strategy for current portal-cycle FKs and existing submission history before editing data-model code. Keep `/electives` functional during the refactor; avoid deploying React and Rust API contract changes separately without a compatibility strategy.
