# Course Electives Phase 2: Domain Contract

**Status:** Owner decisions consolidated 2026-10-27. This document governs Phase 2 and supersedes conflicting provisional rules in the supplied phase package. It defines requirements; it does not implement the service or authorize a live student cycle.

## 1. Scope and terminology

- Course Electives manages electives only. It does not let students select core courses.
- An **elective cycle** binds an explicit planning cycle, academic term/semester, batch/cohort, and any approved program/department scope to a policy and a publication window.
- An administrator explicitly publishes an elective cycle. Publication controls student visibility; choice changes and submissions are allowed only within the configured opening/closing window. Store timestamps in UTC and display/interpret the window in `Asia/Kolkata`.
- A **candidate option** is an eligible elective allocation that passes the cycle and course-decision filters below.
- A **draft** is a mutable student selection set before submission. A **submitted selection** is the student's saved elective choice in the planning allocation system; it is not official course registration and is not a guaranteed seat.
- Students may replace their complete choice set until the cycle closes. Every successful replacement is atomic and auditable.
- There is no separate seat-reservation subsystem and no promise of seat availability.

## 2. Authoritative sources

| Data | Authority | Contract |
|---|---|---|
| Canonical student ID | MySQL `studentdata`.`Student Cvue No.` | Treat as a string end-to-end. Reject a missing ID with a safe notification. Do not fall back to `student_master`. Ignore status/withdrawal fields for eligibility; withdrawn students are removed from the source by the existing process. |
| Registered verification email | MySQL `studentdata`.`EmailID` (currently mapped by `server/models/StudentData.js` to `Email ID`) | Send verification only to the registered address returned by the authoritative lookup. Never accept a client-supplied replacement email. |
| Academic profile | PostgreSQL `app.studentsmajorminor` | Match by canonical student ID. Missing, duplicate, or mismatched profiles must fail safely and be flagged for administrator/data resolution; never guess a record. |
| Candidate eligibility and current planning values | PostgreSQL `app.plan_allocation` and its source cycle/Annexure values | Read the published elective cycle's linked planning cycle, batch, semester, and relevant course metadata. Use `department` for department relationships, never `area`. |
| Course availability | PostgreSQL `app.plan_course_decision` | Course Electives uses only `ACTIVE` and `DROPPED`. The decision must explicitly be `ACTIVE` for an option to be offered. `DROPPED` suppresses the matching cycle/batch/semester/course everywhere in that scope. A missing decision row is **not offered** and must create an administrator-resolution flag. Do not use `FROZEN` semantics or modify unrelated legacy behavior. |
| Course credits | Current planning allocation/Annexure credit value | Do not hardcode a course credit amount. Parse and validate the source strictly; invalid or missing credit data must not be silently treated as zero. |

### Direct MySQL access from Rust

Do not create a PostgreSQL mirror or a synchronization service. The Rust Electives service will query MySQL directly through an asynchronous MySQL pool, following the repository's existing SQLx/MySQL pattern in `rust-photo-service` while keeping the Electives service's PostgreSQL pool for planning and elective data.

The identity pool must use a dedicated, appropriately restricted MySQL principal with read-only access to the minimum required identity fields in `studentdata`; it must not use a broad application/root account. Keep MySQL and PostgreSQL pool configuration distinct, bounded, and secret-free in logs. The exact credential source and deployment wiring must follow the approved service environment and operations practice; this contract does not prescribe or expose credential values. If the identity lookup fails or returns no unique usable record, verification fails safely; do not fall back to PostgreSQL identity data.

Repository evidence: `StudentData.StudentCvueNo` is currently declared as a nullable Sequelize `INTEGER`, and `EmailID` as nullable. This model does not prove live MySQL types or uniqueness. Live DB access is unavailable during this phase. Before authentication implementation, verify column types, exact column names, uniqueness, leading-zero behavior, and email validity in the authorized environment. The Rust lookup and all API/session representations must preserve the canonical ID as a string; if the stored source cannot preserve the canonical value, stop and resolve the source representation rather than coercing or guessing.

## 3. Candidate and decision rules

An option must satisfy **all** of the following:

1. The student has one unambiguous canonical identity and one matching academic profile.
2. The elective cycle is explicitly published and currently open.
3. Planning cycle, batch/cohort, semester, and relevant program/department/course metadata match the elective cycle and student.
4. The allocation has `alloc_class = ELECTIVE` and `status = ELIGIBLE`.
5. A course-decision row exists for the exact `(cycle_id, batch, semester_norm, course_code)` scope and has `decision = ACTIVE`.
6. Its source credits and any cycle-configured group/count rules pass validation.

`SELECTED` is an existing saved choice, not a second candidate option. Return it in the student's saved-selection state and allow changes only within the cycle window. When an existing selection predates the service's audit records, preserve its original allocation/import linkage and explicitly adopt it into the cycle's auditable current-selection history before permitting the service to replace it. Do not make `ALLOCATED`, `FORCED`, `BLOCKED_NEGATIVE`, or `REMOVED` allocations into new options.

Course Electives must fail closed on missing course decisions: suppress the option and produce a durable administrator-resolution item containing the exact scope. This is intentionally stricter than legacy planning/reporting queries that may default a missing decision to `ACTIVE`; do not change unrelated consumers as an incidental change.

## 4. Credit and selection policy

- Initial minimum target: **18 credits per applicable academic term**, as specified by the owner. This is a cycle policy default, not a claim that the handbook universally requires 18 credits.
- Store separate policy settings for `UG`, `BDes`, `PG`, and `MSc`, initially defaulting each to 18 credits. Keep `PG` and `MSc` independently editable. Do not infer a student's policy level from incomplete or ambiguous profile data.
- Administrators configure permitted elective counts/groups from the tagged options and applicable credit requirements; there is no universal hardcoded elective count.
- Policy is scoped/versioned to the applicable program/level, cohort, cycle, and term. Submission validates the active policy version and reports actionable reasons when the target or configured counts cannot be met from available options.
- Show, at minimum, existing allocated credits, eligible elective-credit information, and the projected total as the student edits choices. Distinguish the eligible option pool from the credits actually selected. Do not add every available option to the projected total.
- Compute the projected total from disjoint sources: the cycle's approved existing-allocation credit basis plus the unique currently selected eligible elective courses. Do not double-count a selected course already included in the baseline. The exact allocation statuses included in the existing-credit basis must be explicit in cycle policy; unknown, malformed, or ambiguous source data must be surfaced and must not silently produce a passing total.
- The supplied handbook screenshot is evidence only for the typical program structure and graduation-credit breakdown visibly depicted. Do not claim it proves unstated selection rules, semester policies, or requirements for other programs/cohorts. No broader handbook requirement overrides the owner's initial 18-credit cycle default without a separately approved policy change.

## 5. Safe selection-to-allocation transition

Existing repository behavior provides the transition to reuse:

- `server/service/planning/electives/electiveImportService.js` applies a matched elective selection by updating an existing `plan_allocation` row from `ELIGIBLE` (or, for legacy import only, `SELECTED`) to `SELECTED`.
- `server/db/migrations/workflow_v2/006_headcount_view.sql` includes distinct students with status `ALLOCATED`, `SELECTED`, or `FORCED` in `headcount`; `ELIGIBLE` is not counted. Capacity and demand services consume this view.
- The allocation schema has one row per `(cycle_id, student_id, annexure_id)`. A student submission must update that eligible row, not insert a duplicate allocation.

Required elective state changes:

| Operation | Portal record | Existing `plan_allocation` row |
|---|---|---|
| Save/edit draft | Atomically replace the current draft selection set and append an audit event. | No status change; drafts do not affect planning headcount. |
| Submit or replace before close | Atomically validate the full set, preserve the prior submission in audit history, and write the new current submission/version. | For each newly submitted option, compare-and-set the exact matching `ELECTIVE` row from `ELIGIBLE` to `SELECTED`. For a replaced prior selection that remains `ACTIVE` and eligible, compare-and-set `SELECTED` back to `ELIGIBLE`. All row transitions and submission writes commit or roll back together. |
| Re-submit identical request | Return the prior result for the same idempotency key. | No additional transition and no duplicate headcount. |
| Course becomes `DROPPED` | Invalidate matching drafts and submitted selections while preserving immutable history and recording the reason/scope. | A previously selected matching row must no longer contribute to active headcount; transition it to existing status `REMOVED` in the same transaction as the drop/invalidation, or fail the drop commit if that atomic coordination cannot be guaranteed. Never delete its history. |
| Course decision is missing | Persist/refresh administrator-resolution flag; option is not available. | Do not promote the allocation to `SELECTED`. |

The `ELIGIBLE -> SELECTED` compare-and-set must affect exactly one eligible allocation per submitted option; zero or multiple matches reject the whole transaction and require data/admin resolution. Never create an allocation row to paper over a missing candidate. The selected allocation should carry an explicit reason and a durable link through the service's submission/audit records; do not overload legacy `selection_id` with an unrelated ID namespace.

The planning headcount view already counts `SELECTED`, so the transition causes the existing course headcount/capacity inputs to reflect committed student choices without a separate reservation table. Capacity reporting remains a planning headcount, not an available-seat guarantee. Existing reports currently do not all exclude dropped courses consistently: the view does not join decisions, and `courseReviewService.setDecisions` currently writes the drop without coordinating student selections. Phase 6/7 implementation must add the necessary atomic invalidation integration and ensure applicable reporting excludes the dropped allocation; do not silently broaden unrelated legacy behavior.

## 6. Drop, revision, and audit behavior

- Recheck cycle publication/window, student-profile match, exact allocation eligibility, explicit `ACTIVE` decision, policy version, and credit/count requirements on every draft replacement and final submission—not only when options are first rendered.
- Do not trust browser-cached options. A dropped or otherwise ineligible option is rejected at commit even if it appeared in an earlier response.
- When a course is dropped, invalidate affected drafts immediately and remove the option from reads. Preserve submitted history; mark the current selection invalidated and transition its planning allocation to `REMOVED` as defined above. The student must choose a valid replacement before close if the policy still requires the configured count/credit target.
- There is no seat reservation to release. `SELECTED` is a planning choice/headcount state only, not registration, enrollment confirmation, or a seat guarantee.
- Every draft replacement, submission, replacement, drop invalidation, administrator resolution, and policy-version change is auditable. Never silently delete or rewrite historical submission events.

## 7. Checks intentionally not enforced

Do not claim prerequisites, timetable-conflict checks, or actual seat availability were checked or passed until authoritative sources and institutional policies are verified. No separate seat-reservation system is to be built. Planning capacity/headcount is not a reservation source. The service must label these checks as unavailable/not enforced rather than presenting a false pass.

## 8. Phase 2 acceptance and boundaries

- [x] Owner scope and decisions consolidated without re-confirmation.
- [x] Student identity, academic profile, and direct MySQL access boundary documented.
- [x] Option, decision, missing-record, and department matching rules documented.
- [x] Initial credit defaults and program/level separation documented.
- [x] Existing `ELIGIBLE -> SELECTED` state transition and headcount effect verified in repository source.
- [x] Draft, replacement, idempotency, drop invalidation, and audit requirements documented.
- [x] No separate seat-reservation subsystem included.
- [ ] Original handbook policy beyond the owner-provided screenshot/decisions remains unverified; do not claim independent handbook validation.
- [ ] Live identity schema and allocation/profile data remain unverified because no live database connectivity is available. These are implementation verification gates, not reasons to re-open the owner decisions.

Phase 2 output is this domain contract. Do not begin Phase 3 schema/migration work until the user authorizes Phase 3.
