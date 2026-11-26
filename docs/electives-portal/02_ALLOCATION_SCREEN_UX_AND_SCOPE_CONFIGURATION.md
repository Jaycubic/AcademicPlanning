# 02 — Allocation Screen UX and Admin Scope Configuration

## 1. Screen placement

The admin controls must be a section/tab **inside `Code/src/pages/planning/workflow/stages/AllocationStage.jsx`**, using the already selected Planning cycle. Do not navigate to `/course-electives/admin` or a standalone Electives stage to configure student selection.

A suitable top-level Allocation screen structure is:

- **Allocation Grid** — preserve existing allocation filters and rows.
- **Student Elective Selection** — new embedded subpanel.

The new subpanel may contain its own secondary tabs to reuse current functions:

1. Window & Audience
2. Courses / Tags
3. Student Status
4. Submissions / Selections
5. Needs Re-selection
6. Credit Shortfall
7. Force Allocation (existing drawer or action)

Do not build another “Overview” placeholder without usable status. The first view should show cycle identity and operational status for the current cycle.

## 2. Planning cycle context (read-only in the subpanel)

Use the `cycle` prop and `cycle.id` passed to AllocationStage. Display context as read-only metadata:

- existing cycle academic year (`plan_cycle.academic_year`);
- annexure academic year (`plan_cycle.annexure_academic_year`) when useful;
- existing cycle status;
- configured batches from `cycle.config.allocation.batches`;
- available semesters derived from the current cycle's `app.plan_allocation` rows;
- allocation run status and count of ELECTIVE/ELIGIBLE tagged rows.

Do **not** offer editable fields for Planning cycle ID, academic year, or a new cycle title. Do not type batch values into a new cycle form. Do not invent new batches; choices come from existing allocation scope.

## 3. Audience selector

The admin configures who can see the selection window while remaining within the current planning cycle.

Required audience modes:

- **Selected batches**: multi-select one or more batches from the existing cycle's configured batch list. Default list is preloaded from `cycle.config.allocation.batches`.
- **Selected students**: searchable multi-select of student IDs/names from students who actually occur in the current planning cycle's allocation/profile sources. Search should permit direct canonical student ID entry and resolve it to a verified row before inclusion.
- Optional combination: administrators may target batches plus explicit student additions/exclusions only if the UI and backend make precedence unambiguous. Prefer one simple explicit mode per selection window if no real requirement needs mixed targeting.

Audience safety:
- Reject any batch not in the selected planning cycle's configured scope.
- Reject a student who has no applicable row in the existing cycle/scope or whose profile can't be matched to the canonical student ID.
- Show an exact preview count before publishing.
- Keep student-specific overrides bounded to this planning cycle; never let an admin target arbitrary student IDs outside the cycle.
- Every query and mutation must include `planning_cycle_id` and applicable term/scope. Do not rely on frontend-only filters for authorization.

## 4. Semester and department

Do not ask admins to type a semester from scratch. Derive the available normalized semester values from the current cycle's allocation rows, show only valid terms, and let the admin pick one or more intended terms where the existing cycle can contain multiple terms. Student choices/credit totals are computed separately per normalized term.

Use `department` as the department relationship/field, as specified by the owner. Do not silently substitute `area`. If optional department filtering is offered, choices should be derived from available `plan_allocation.department` values and validated on the server.

## 5. Window configuration

The subpanel should include:

- Window state: not configured / draft / published / open / paused / closed.
- Open at / close at using institution-local `Asia/Kolkata` display, stored as timezone-aware timestamps.
- Initial minimum term credit target: 18 credits, with per-program-level policy configurations for UG, BDes, PG and MSc so levels can later diverge.
- Maximum allowed elective count and any tagged group rules configurable by an admin for the selected audience/scope.
- A server-calculated preview: total students targeted, number with eligible options, number already selected, number below 18 credits, number with missing course decisions, and number of eligible courses in scope.
- Explicit Publish, Pause, Resume and Close actions with confirmation, actor/timestamp audit, and server-side state-transition validation.

The default count/choice requirements must be derived from actual tagged allocations and credit rules. One student may need one course, another two or more; do not hardcode a universal elective count.

## 6. Publication gate

Publishing is explicit. The Publish action must be disabled until:

- the current planning cycle exists and has not been locked in a way that prohibits edits;
- a successful allocation run exists and relevant elective tags are present;
- audience/term targeting is valid and targets actual cycle allocations;
- all candidate courses have explicit `ACTIVE` or `DROPPED` decisions; missing decision records are flagged and excluded;
- the policy JSON/config validates;
- opening/closing window and target counts are valid;
- internal workflow dependencies allow publication (do not bypass course review if the existing workflow requires it).

A user-facing publish control may sit inside Allocation while the internal ELECTIVES workflow state remains a child lifecycle gate. Preserve the existing `CAPACITY` dependency on elective completion unless the stage design is intentionally migrated and all affected tests are updated.

## 7. Reuse existing UI logic

Refactor and reuse functionality from `ElectivesStage.jsx` and `ForceAllocateDrawer.jsx`. Avoid copying the same course-list and force-allocation implementation into a second component.

Keep in the embedded subpanel:
- course summary filtered by batch, term, department, decision;
- explicit Drop / Reactivate actions for elective courses inside this Allocation subpanel, reusing the existing Planning course-decision mutation and audit path (do not create another drop state/table);
- student lookup and their existing elective tags;
- saved selections/submissions;
- students needing re-selection after a drop;
- credit shortfall reporting;
- force allocation with reason, scope preview and existing conflict policy;
- existing export or report actions where useful.

Drop-related actions must be reachable from this Allocation subpanel and call the existing planning course-decision/allocation logic. The decision persists to the same `app.plan_course_decision` row that Course Review uses, so the current Course Review screen remains consistent. Do not create a separate `portal_course_drop` or another drop flag. Core-course drop restrictions from existing Course Review must remain in force; this added control is for elective offerings.

## 8. Mobile and responsive details

The admin panel is an internal desktop workflow but must remain usable in smaller screens: multi-select lists should have bounded height and search, tables scroll horizontally, buttons have visible loading/disabled states, errors are actionable, and no action looks successful before the API confirms commit. The public student page must remain responsive on iOS Safari, Android Chrome, and desktop.

## 9. Screenshot-specific acceptance

The form shown in the screenshot must no longer exist as a standalone “Create a draft cycle” screen. Specifically:

- no editable Planning Cycle ID field;
- no manually entered academic year/batch/semester to define a second portal cycle;
- no admin-created independent draft elective cycle;
- the selected Planning cycle already appears in Allocation as context;
- available batches/terms/students preload from existing planning data;
- the admin only configures audience, dates, credit/count/group rules, then publishes that selection window within the existing cycle.
