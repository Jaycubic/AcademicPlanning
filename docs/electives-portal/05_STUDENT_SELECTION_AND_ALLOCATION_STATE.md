# 05 — Student Selection, Course Drops, Credits, and Allocation State

## 1. Student sees existing planning data, not a new catalog

The student page `/electives` stays as the public entry point. After student ID/email-code verification, Rust resolves the student's canonical ID and academic profile, then finds the student's existing allocation rows in the applicable `plan_cycle`.

The page does not create cycles, import elective catalogs or let the student change the batch, term, or semester identity. It shows only selection windows that are published, currently open and targeted to that student. When a planning cycle encompasses multiple academic terms (e.g. Monsoon / Spring or Term 1 / Term 2), the student views and selects options within the specific published term(s) (`target_terms`). The option list is computed strictly from the plan's actual tags, term assignments, and course decisions.

## 2. Exact option eligibility

For a new student choice, all conditions must pass:

- selected existing `plan_cycle.id` matches the row's `cycle_id`;
- `alloc_class = 'ELECTIVE'`;
- `status = 'ELIGIBLE'`;
- student ID matches the authenticated canonical student ID;
- batch, normalized term (`semester_norm` / `term`), and optional department match the published window and the student's actual row/profile;
- the target term matches one of the window's configured `target_terms` and matches the specific term being queried (`/terms/{semesterNorm}/options`);
- an explicit matching `plan_course_decision` row says `ACTIVE` for that cycle, batch, term, and course code;
- the selection window is in the published/open interval and target scope includes the student;
- course credits parse and pass policy checks for that specific term.

A saved `SELECTED` allocation is displayed as the student's current choice for that term and can be deselected/replaced within the open window, subject to the applicable count/credit rules and no admin force-lock. Do not return another student's selected rows, and do not show options belonging to a different term than the one actively selected in the portal.

## 3. Student ID and profile

Use the existing MySQL `studentdata` table directly, as already configured in the Rust service. Use `Student Cvue No.` as the canonical ID and `EmailID` as the registered email. Ignore status/withdrawal flags as instructed because the existing cleanup process removes withdrawn students from the source. Reject missing ID/email or an unresolvable academic profile with a proper message; never fall back to `student_master`.

Use `studentsmajorminor` as the authority for major/minor data, matching by canonical ID to the extent validated by current source code. Keep ID handling string-safe and preserve leading zeros if source values can contain them. Profile verification and term eligibility must be confirmed before option calculation.

## 4. Credit logic: strict per-term evaluation

The student sees a distinct, non-overlapping credit summary for each targeted term:

- existing allocated CORE credits for the selected term;
- credits from current saved elective selections for that term;
- projected term total (core + selected electives for that term);
- the configured minimum term credit target (initially 18 for UG, BDes, PG and MSc, with independent policy values per level);
- remaining credit shortfall for that term, if any;
- elective credits available but not yet selected for that term (separate from projected total).

### Strict per-term credit rules:

1. **No cross-term pooling**: Credits must NEVER be pooled or averaged across different terms. An 18-credit minimum applies independently to each targeted term. Surplus credits in Term 1 cannot satisfy a credit shortfall in Term 2.
2. **Deterministic formula**:
   - $\text{Projected Term Total} = \sum \text{Allocated Core Credits}_{\text{term}} + \sum \text{Selected Elective Credits}_{\text{term}}$
   - $\text{Remaining Term Shortfall} = \max(0, \text{Configured Min Term Credits} - \text{Projected Term Total})$
3. **Verified course credits**: Calculate from verified course credits in `plan_allocation`, not a fixed credit-per-course assumption. Apply the exact normalized term (`semester_norm` / `term`) and `plan_cycle.id` to all parts of the calculation.
4. **Zero-elective scenario**: If a student already has at least 18 core credits in a term and policy permits zero electives, show the status as met/complete rather than forcing unnecessary choices; if group rules or admin min/max require choices, validate those constraints separately.
5. **No valid combination**: If available elective options for that term cannot bring the student to the 18-credit minimum, return a clear “no valid combination / administrator resolution required” message rather than creating an invalid selection.

The source screenshot of the handbook shows the typical three-year Major–Minor structure and 120-credit graduation requirement. Don't extrapolate rules beyond what is evidenced; use the owner's specified 18-credit term policy as the configured initial default and keep level rules editable per term/level.

## 5. Save, submit, replace: term-scoped idempotency

- **Term-specific endpoints**: Draft save and final submit use dedicated term endpoints:
  - `PUT /student/planning-cycles/{planningCycleId}/terms/{semesterNorm}/draft`
  - `POST /student/planning-cycles/{planningCycleId}/terms/{semesterNorm}/submit`
- **Scoped identity & idempotency**: Requests carry an idempotency key; server computes its canonical request hash scoped by `(planning_cycle_id, student_id, semester_norm)`. Submitting choices for Term 1 does not mutate, lock, or interfere with choices for Term 2.
- **Transactional re-verification**: The commit transaction rechecks window state, deadline, active target terms, current allocations, course decisions for that term, and credit/group policy for that term.
- **Atomic state transition**: Selection revision records and the corresponding `plan_allocation` row transitions (`ELIGIBLE -> SELECTED` or `SELECTED -> ELIGIBLE`) occur in the exact same database transaction for that specific term.
- **Deadline flexibility**: A student may change choices per term until the configured window deadline, unless an admin force-lock is applied.
- **Force-lock protection**: If a course in that term is admin-forced/locked (`FORCED`), follow existing force-allocation semantics; the student cannot deselect or unforce it.

## 6. Course drop, after student selection: term-aware resolution

The owner scenario: only a few students choose a course in a given term; administration discusses it with faculty and decides the course should be dropped. The course must disappear from eligible options for that term, and affected students must be asked to choose another option for that term.

Use a single course-decision source (`app.plan_course_decision`) and the existing Planning course-decision operation; no second portal drop flag.

The drop operation and downstream resolution must:

1. persist `DROPPED` for the exact existing planning cycle, batch, normalized term (`semester_norm` / `term`), and normalized course code;
2. immediately make the course unavailable to subsequent option reads and commits for that term;
3. identify students whose current `SELECTED`/eligible records for that specific cycle, batch, and term refer to that course;
4. change/invalidate affected active allocation state consistently (set to `REMOVED` with status reason; never revert the dropped course to `ELIGIBLE`);
5. preserve submission revision and decision/audit history with term metadata;
6. add affected students to the Needs Re-selection queue, tagged with the specific term and credit shortfall resulting from the drop;
7. show admins counts and affected student rows per term in the Allocation subpanel;
8. allow a replacement selection when the window remains open, or let the administrator manage a post-deadline resolution for that term.

Do these status/selection updates transactionally or via a durable, idempotent resolution job with visible status; don't leave a successful drop that silently leaves inconsistent `SELECTED` rows in any term. The existing Node drop/release services must be reviewed because `electiveService.js` currently has separate course-drop, release and needs-reselect logic.

## 7. Force allocation: term-level targeting

Keep the existing `ForceAllocateDrawer` and `electiveService.forceAllocate` semantics:
- administrator targets a specific planning cycle, batch scope or explicit student IDs, and a specific term (`semester_norm`);
- a reason is mandatory if existing service contract requires it;
- apply existing cross-listing/negative-conflict checks and audited override rules within the targeted term;
- preserve `FORCED` as distinct from `SELECTED`;
- make results, skipped students and reasons visible per term;
- update current allocation/shortfall/reselection panels for that term after a successful operation.

The portal is not permission to bypass existing planning conflict/authorization controls, nor can it apply forced allocations across terms without explicit term specification.

## 8. Course decision states: per-term granularity

For this portal only, evaluated per `(planning_cycle_id, batch, term/semester_norm, course_code)`:
- `ACTIVE`: can be eligible in that term if the row is otherwise `ELIGIBLE` and all scope/policy checks pass.
- `DROPPED`: unavailable in that term; invalidate affected current choice and enqueue term-specific re-selection handling.
- missing row: unavailable in that term and must be resolved by an administrator.
- do not support `FROZEN` semantics in this portal UI or API. Existing legacy tables/code may still contain that value; do not rewrite unrelated planning model constraints as part of this change.

## 9. No seat reservation subsystem

Do not create a reservation table/service or hold seat counters. A successful student selection updates the existing allocation state and the planning/capacity reports for the applicable term. The system must still handle simultaneous submissions safely at the allocation row/transaction level per term and prevent duplicate selections. Do not describe it as registrar enrolment unless the institution's existing process defines it that way.
