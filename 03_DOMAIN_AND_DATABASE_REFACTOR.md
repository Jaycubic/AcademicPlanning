# 03 — Domain, Source of Truth, and Database Refactor

## 1. Current schema issue

`server/db/migrations/20261027_electives_portal.sql` currently introduces `app.elective_portal_cycle` with its own UUID plus duplicated `planning_cycle_id`, academic year, term, batch, level, department and display title. Policies, candidate snapshots, submissions, submission items and portal audit events then refer to that portal-cycle UUID. The Rust admin API creates it explicitly.

That data shape is what enabled the screenshot's “Create a draft cycle” UI. The corrected design uses the existing `app.plan_cycle` as the sole planning cycle and treats student selection configuration as a subordinate setting/window.

## 2. Existing planner source fields

The existing `PlanCycle` model (`server/server/models/planning/PlanCycle.js`) uses integer `id`, `academic_year`, `annexure_academic_year`, cycle `status`, and JSONB `config`. Its allocation scope is read in existing UI from `cycle.config.allocation.batches`.

The existing `PlanAllocation` model (`server/server/models/planning/PlanAllocation.js`) includes:

- `cycle_id` (the integer PlanCycle ID);
- `student_id`, `batch`, `academic_year`, `semester`, `semester_norm`;
- `course_code`, `course_title`, `credits`, `annexure_id`;
- `attribute`, `category`, `area`, `department`;
- `alloc_class` and `source_type`;
- `status` values including `ALLOCATED`, `ELIGIBLE`, `SELECTED`, `FORCED`, `BLOCKED_NEGATIVE`, `REMOVED`;
- selection/audit fields such as `selection_id`, `decided_by`, `decided_at`, and `status_reason`.

Use those rows, as well as `PlanCourseDecision`, to drive eligibility. Do not build an independent course list from the admin form.

## 3. Target domain objects

Implement a **selection configuration/window attached to `plan_cycle`**, not a second planning cycle. A recommended logical model is:

### `plan_elective_selection_config` (or equivalent)

- Primary/unique parent key: existing `planning_cycle_id INTEGER` referencing `app.plan_cycle(id)`; one current configuration per planning cycle, or an explicitly versioned config if history requires it.
- `state`: `DISABLED`, `DRAFT`, `PUBLISHED`, `OPEN`, `PAUSED`, `CLOSED` (use only states the UI/service needs; define allowed transitions centrally).
- `opens_at`, `closes_at`, timezone default `Asia/Kolkata`.
- `scope_config`: validated batch/student/term target references or child target rows; avoid arbitrary IDs stored without validation.
- `policy_by_program_level`: separate UG, BDES, PG, MSC settings, initially set to the owner-specified 18-credit target while preserving independent changes later.
- configured elective count limits/group rules using source tags (`category`, `attribute` and any verified tag field); version, row version, published actor/time and update actor/time.

### Scope/targets

Use a child target table or validated config that can represent selected existing batch(es), term(s), and explicit student IDs. A robust child table is preferable if exact student/audience inclusion needs querying/audit. Every target must be validated against current `plan_allocation`/cycle configuration at save and publish time. Do not create one portal cycle per batch or per student.

### Submission / history

Keep a durable per-student submission/revision record attached to the existing planning cycle and applicable term/scope. A uniqueness key must prevent two active submission heads for the same student + planning cycle + term/policy scope. Keep immutable revision items or equivalent audit history. Store a reference to the source `plan_allocation.id` and snapshot of course code/title/credits needed for history.

The exact final table names and keys may follow existing migration conventions, but the schema must be anchored to the existing integer `plan_cycle.id`. A child UUID used as an internal window/revision identifier is acceptable; it must not act as a second planning-cycle identity or require manual cycle creation.

## 4. Do not assume migration state

No staging/production database access was supplied. The coding agent must not claim the existing migration is applied or unapplied.

Before implementing migrations, inspect repository migration order/registry and source history. Then provide one of two safe plans:

- **Not deployed anywhere:** modify the feature design before initial release according to repository migration policy, without rewriting a migration that another environment may already have consumed.
- **Possibly deployed:** add a forward migration that creates the new config/target model, migrates existing records and FK relationships safely, preserves historical submission/audit information, and prevents new use of the old admin-created portal-cycle path. Do not delete old data or tables in the same unverified step.

The current migration has dependent FKs: `elective_portal_policy`, `elective_portal_candidate_snapshot`, `elective_portal_student_submission`, `elective_portal_submission_item` and `elective_portal_audit_event` refer to `elective_portal_cycle`. Migration documentation must account for all of them. `elective_portal_course_resolution` already references `app.plan_cycle` separately. Auth session/challenge, rate-limit, idempotency and email outbox tables should not be casually deleted; preserve their relevant security/operational behavior.

Never run migrations against production as part of this task. Generate migration files and offline/static checks only. A later authorized operator will back up and apply the migration after review.

## 5. Data rules

### Course option query

For each authenticated student, the backend must resolve the existing planning cycle and current academic profile. Return new options only where all of the following hold:

1. allocation `cycle_id` equals the existing `plan_cycle.id`;
2. `alloc_class = 'ELECTIVE'`;
3. `status = 'ELIGIBLE'` for a new choice;
4. student ID, batch, normalized term and any configured department scope match the student/window;
5. course decision has an explicit matching `ACTIVE` row in `app.plan_course_decision` keyed by cycle, batch, normalized semester and normalized course code;
6. credits parse to a valid non-negative numeric value;
7. the window is published and open now, and the student matches the configured audience.

A `SELECTED` allocation is returned only as a saved-choice representation to that student. It must not be counted as an additional eligible/new option. Never infer that a planning allocation is an official registrar enrolment; it is the planning selection/allocation state.

### Missing and dropped decisions

- `DROPPED`: hide the option and resolve affected selected allocations consistently.
- No decision row: hide the option and create/retain an admin-visible data-resolution issue.
- `ACTIVE`: option can pass the decision gate if all other checks pass.
- The Electives Portal must not treat `FROZEN` as a supported decision. The legacy `PlanCourseDecision` model may still allow that value for existing non-portal logic; don't remove it there without a separate migration/owner approval.

### Credit calculations

- Credits come from existing allocation rows/course data, never a global “3 credits per course” assumption.
- Compute core/base credits and selected elective credits separately per normalized term.
- Projected total = the verified core/base total for the term + the currently selected electives for that term.
- Show available elective-credit potential separately; do not incorrectly add every eligible elective to projected total.
- Initial policy minimum is 18 term credits for UG, BDes, PG and MSc, kept separately configurable by level so later policy differences do not require code edits.
- Admin-configured total elective limit and tag group min/max rules must be validated server-side. Do not hardcode one elective count for all students.
- The exact credit-bearing status set should be aligned with existing planning reports. The earlier Rust default `ALLOCATED, FORCED` must not silently omit a valid status if existing planning semantics count `SELECTED`; the policy must explicitly use the correct source statuses per `alloc_class`.

## 6. MySQL identity source

Use the existing MySQL `studentdata` connection directly; do not create a PostgreSQL identity mirror. Use `Student Cvue No.` as the canonical ID and `EmailID` as the registered email. The owner's policy is to ignore student status/withdrawal fields because an existing process removes withdrawn students from `studentdata`.

Do not silently substitute `student_master`. The `StudentData.js` model declares `StudentCvueNo` as `INTEGER`, but Rust's database code checks whether the actual source column is character-based. Preserve the real identifier exactly (string path, no blind casts/trim that changes identity). Document the model/schema mismatch and correct the mapping only after source-level evidence permits it. Missing ID or missing match rejects the student with a user-appropriate message; never guess a profile or pick one duplicate arbitrarily.

## 7. Concurrency and lifecycle

- Save/submit and corresponding `plan_allocation` status changes occur in one PostgreSQL transaction.
- Use idempotency and row-level or serializable locking with retries for serialization/deadlock errors; do not claim exactly-once delivery from idempotency alone.
- Lock/recheck window status, deadlines, candidate eligibility, explicit course decision and current selection policy inside the same transaction that commits.
- Repeated saves must not duplicate or strand `SELECTED` rows.
- Preserve previous revisions for audit; the active allocation state should represent the latest valid selection.
- On admin drop, invalidate/mark affected selections, retain history and make affected students visible in the re-selection queue. Do not delete the evidence of prior choice.
