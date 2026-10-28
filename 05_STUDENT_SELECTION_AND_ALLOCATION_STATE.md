# 05 — Student Selection, Course Drops, Credits, and Allocation State

## 1. Student sees existing planning data, not a new catalog

The student page `/electives` stays as the public entry point. After student ID/email-code verification, Rust resolves the student's canonical ID and academic profile, then finds the student's existing allocation rows in the applicable `plan_cycle`.

The page does not create cycles, import elective catalogs or let the student change the batch/semester identity. It shows only selection windows that are published, currently open and targeted to that student. The option list is computed from the plan's actual tags and decisions.

## 2. Exact option eligibility

For a new student choice, all conditions must pass:

- selected existing `plan_cycle.id` matches the row's `cycle_id`;
- `alloc_class = 'ELECTIVE'`;
- `status = 'ELIGIBLE'`;
- student ID matches the authenticated canonical student ID;
- batch, term/semester and optional department match the published window and the student's actual row/profile;
- an explicit matching `plan_course_decision` row says `ACTIVE`;
- the selection window is in the published/open interval and target scope includes the student;
- course credits parse and pass policy checks.

A saved `SELECTED` allocation is displayed as the student's current choice and can be deselected/replaced within the open window, subject to the applicable count/credit rules and no admin force-lock. Do not return another student's selected rows.

## 3. Student ID and profile

Use the existing MySQL `studentdata` table directly, as already configured in the Rust service. Use `Student Cvue No.` as the canonical ID and `EmailID` as the registered email. Ignore status/withdrawal flags as instructed because the existing cleanup process removes withdrawn students from the source. Reject missing ID/email or an unresolvable academic profile with a proper message; never fall back to `student_master`.

Use `studentsmajorminor` as the authority for major/minor data, matching by canonical ID to the extent validated by current source code. Keep ID handling string-safe and preserve leading zeros if source values can contain them.

## 4. Credit logic

The student sees at least:

- existing allocated CORE credits for the selected term;
- credits from current saved elective selections;
- projected term total (core + selected electives);
- the configured minimum (initially 18 for UG, BDes, PG and MSc, with independent policy values per level);
- remaining credit shortfall, if any;
- elective credits available but not yet selected (separate from projected total).

Calculate from verified course credits, not a fixed credit-per-course assumption. Apply the same normalized semester and `plan_cycle.id` to all parts of the calculation. Do not add all eligible choices to the projected total. If a student already has at least 18 credits and the policy permits no elective selection, show the status accurately rather than forcing unnecessary choices; if group rules or the administrator's explicit maximum/minimum require choices, validate those constraints separately.

Admin configuration includes maximum electives and tagged-group count rules. Server-side validation uses the target student's own options and credit policy. If no combination can reach 18 credits, return a clear “no valid combination / administrator resolution required” message and do not create a successful selection pretending the target was met.

The source screenshot of the handbook shows the typical three-year Major–Minor structure and 120-credit graduation requirement. Don't extrapolate rules beyond what is evidenced; use the owner's specified 18-credit term policy as the configured initial default and keep level rules editable.

## 5. Save, submit, replace

- Draft save and final submit use the same authenticated student, existing planning cycle ID, exact term and target scope.
- Client requests carry an idempotency key; server computes its own canonical request hash.
- Commit rechecks window state, deadline, current allocations, course decisions and credit/group policy.
- Selection table/audit revision is written in the same transaction as the corresponding `plan_allocation` statuses.
- A student may change choices until the configured deadline, as the owner decided.
- If the selected course is admin-forced/locked, follow existing force-allocation semantics rather than allowing a student to unforce it.

## 6. Course drop, after student selection

The owner scenario: only a few students choose a course; administration discusses it with faculty and decides the course should be dropped. The course must then disappear from the eligible options and affected students must be asked to choose another option.

Use a single course-decision source (`app.plan_course_decision`) and the existing Planning course-decision operation; no second portal drop flag.

The drop operation and downstream resolution must:

1. persist `DROPPED` for the correct existing planning cycle, batch, semester and normalized course code;
2. immediately make the course unavailable to subsequent option reads and commits;
3. identify students whose current `SELECTED`/eligible affected records refer to that course;
4. change/invalidate affected active allocation state consistently (prefer `REMOVED` with reason or an equivalent established invalidation status; don't set the dropped row back to `ELIGIBLE`, because that would risk the course reappearing);
5. preserve submission revision and decision/audit history;
6. add affected students to the Needs Re-selection queue;
7. show admins counts and affected student rows in the Allocation subpanel;
8. allow a replacement selection when the window remains open, or let the administrator manage a post-deadline resolution.

Do these status/selection updates transactionally or via a durable, idempotent resolution job with visible status; don't leave a successful drop that silently leaves inconsistent `SELECTED` rows. The existing Node drop/release services must be reviewed because `electiveService.js` currently has separate course-drop, release and needs-reselect logic.

## 7. Force allocation

Keep the existing `ForceAllocateDrawer` and `electiveService.forceAllocate` semantics:
- administrator can target batch scope or explicit student IDs (after confirming these map to the existing cycle);
- a reason is mandatory if existing service contract requires it;
- apply existing cross-listing/negative-conflict checks and audited override rules;
- preserve `FORCED` as distinct from `SELECTED`;
- make results, skipped students and reasons visible;
- update current allocation/shortfall/reselection panels after a successful operation.

The portal is not permission to bypass existing planning conflict/authorization controls.

## 8. Course decision states

For this portal only:
- `ACTIVE`: can be eligible if the row is otherwise `ELIGIBLE` and all scope/policy checks pass.
- `DROPPED`: unavailable, invalidate affected current choice and enqueue re-selection handling.
- missing row: unavailable and must be resolved by an administrator.
- do not support `FROZEN` semantics in this portal UI or API. Existing legacy tables/code may still contain that value; do not rewrite unrelated planning model constraints as part of this change.

## 9. No seat reservation subsystem

Do not create a reservation table/service or hold seat counters. A successful student selection updates the existing allocation state and the planning/capacity reports. The system must still handle simultaneous submissions safely at the allocation row/transaction level and prevent duplicate selections. Do not describe it as registrar enrolment unless the institution's existing process defines it that way.
