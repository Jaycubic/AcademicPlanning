# Coding Agent Prompt — Implement the Integrated Electives Correction

Use this instruction and the accompanying Markdown files as the implementation contract. The uploaded source archives are the baseline. **Do not build another Electives Portal administration page or ask an admin to create a draft elective cycle.**

## Required end state

Elective selection configuration and management must live **inside the existing Planning → Allocate → Allocation screen** for the currently selected `app.plan_cycle.id`. Existing cycle creation remains in the Planning workflow. Existing allocation generates the tagged electives. Admins select target batches (preloaded from `cycle.config.allocation.batches`) and/or specific students from the current cycle, configure the selection window and rules, then explicitly publish it from that Allocation subpanel.

The student-facing `/electives` URL stays. It must load only published/open selection windows attached to an existing planning cycle and show options from the student's real eligible allocation rows. The portal and admin APIs must not require a second portal-cycle UUID as an independent cycle identity.

## Code facts you must preserve

- `Code/src/pages/planning/workflow/stages/AllocationStage.jsx` already owns the selected cycle, batch scope, Allocation grid and elective-tag run summary.
- `Code/src/pages/planning/workflow/stages/ElectivesStage.jsx` already has course/student/submission/reselection/credit-shortfall views and uses `ForceAllocateDrawer`.
- `Code/src/pages/planning/workflow/stages/CourseReviewStage.jsx` already has Drop/Reactivate actions through the existing review service, with core-course safeguards.
- `server/server/service/planning/electives/electiveService.js` already contains force, unforce, release, low-enrolment drop and needs-reselection operations.
- Rust currently creates `app.elective_portal_cycle` through `POST /admin/cycles`; `student.rs` resolves options by that portal-cycle UUID and updates existing `app.plan_allocation` rows during student submission. Refactor this code rather than layering on a second source of truth.
- `plan_cycle.config` is JSONB and already contains allocation configuration; `plan_allocation` is the source of current cycle/student/course/credit/tag/status data.
- Node's `server/routes/electivesPortalRoutes.js` already proxies the Rust service and performs admin checks. Preserve that security boundary.

## Execute in order

1. Read `00` through `08` and inspect the exact source files in `01` before edits. Record which tests/build commands are available.
2. Implement the domain/API refactor so a selection configuration/window is attached to the existing planning cycle and supports selected batches and specific students. Keep term scope from existing allocation rows, not manual cycle creation.
3. Preserve `plan_allocation` as the operational source of truth. Student choice changes `ELIGIBLE` to `SELECTED`; existing admin force allocation remains `FORCED`; maintain revision/audit history and idempotency.
4. Embed the elective admin panel in `AllocationStage`. Reuse the existing `ElectivesStage` functionality and existing planning services instead of duplicating them.
5. Add elective drop/reactivate actions inside the Allocation subpanel using the existing `PlanCourseDecision` mutation path. Course Review must reflect the same decision. Reconcile selected students on drop, retain history, and show a re-selection queue.
6. Remove the standalone `/course-electives/admin` workflow and old create-draft-cycle UI/API. Redirect the old admin URL to the Allocation subpanel for compatibility. Keep `/electives` for students.
7. Refactor Rust admin/student queries away from a separately created portal cycle. Preserve security, direct MySQL identity access, transaction safety, idempotency and no-store headers.
8. Produce a migration/backfill plan for any existing portal-cycle-based tables. Do not assume migration state; do not execute production migration. Never automatically run migrations during service startup.
9. Implement and run the relevant unit, API, frontend, workflow, concurrency and mobile tests described in `07`. Run all tests available without production credentials; report unavailable DB/infrastructure checks honestly.
10. Return the changed-file list, exact test commands/results, API examples, migration instructions and route/UI summary.

## Constraints

- Do not change unrelated existing user edits or rewrite the broader Planning engine.
- Do not add a PostgreSQL identity mirror; Rust uses the existing MySQL `studentdata` connection directly.
- Use `Student Cvue No.` as canonical student ID and `EmailID` as registered email; do not fall back to `student_master`.
- Do not implement prerequisite/timetable enforcement without verified authoritative sources.
- Do not build a seat reservation subsystem.
- Do not guess production schema status or claim production/staging tests were run. The agent has no production/staging access.
- Do not stop to ask the owner to repeat already-settled requirements. Only surface a real blocker that cannot be handled safely from the supplied requirements/source.

## Definition of done

- No admin sees a standalone form to create an elective cycle.
- The Allocation screen includes audience selection, configuration, publication, course drop/reactivation, force allocation, submissions, shortfall and re-selection management.
- Every cycle/batch/term/student scope is validated against the existing planning cycle and allocation data.
- A student submission updates the existing allocation row(s) and downstream counts correctly.
- A course dropped in Allocation immediately becomes unavailable and triggers consistent affected-student resolution; Course Review shows the same drop.
- The hidden internal ELECTIVES workflow gate remains compatible with Capacity, without a separate Electives navigation destination.
- The public `/electives` page remains functional and cycle/window selection is based on the existing Planning cycle.
- Tests, build results and non-executed deployment requirements are documented.
