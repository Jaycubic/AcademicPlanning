# 00 — Non-Negotiable Architecture: Electives Belong to the Existing Planning Cycle

## 1. The defect to correct

The uploaded implementation creates a second admin workflow:

- `Code/src/pages/ElectivesPortalAdmin.jsx` displays “Create a draft cycle” and asks for a Planning Cycle ID, academic year, semester, batch, program level, department, title, opening/closing times, credits and elective limits.
- `POST /api/electives-portal/v1/admin/cycles` proxies to Rust `POST /internal/v1/admin/cycles`.
- `rust-electives-service/src/routes/admin.rs::create_cycle` inserts a new UUID row into `app.elective_portal_cycle`, a separate object linked to `app.plan_cycle`.
- The student page selects that separate portal-cycle UUID, not the existing planning-cycle ID.

This duplicates cycle setup and creates a second source of scope. It is the mistake being corrected.

## 2. Intended ownership boundaries

| Concern | Authoritative owner | Portal behavior |
|---|---|---|
| Planning cycle and academic year | `app.plan_cycle` | Must reuse the selected existing planning cycle. |
| Batch scope | Existing cycle setup, particularly `plan_cycle.config.allocation.batches` | Preload the available batches; let admin select a subset. Never ask admin to type a new batch to create an elective cycle. |
| Tagged elective options | Existing allocation run and `app.plan_allocation` | Read existing tags. Do not create a parallel elective catalog. |
| Student academic profile | `app.studentsmajorminor` / existing allocation's verified profile path | Use the same source as planning allocation; do not reconstruct major/minor eligibility in the portal. |
| Student ID/email | MySQL `studentdata`: `Student Cvue No.`, `EmailID` | Query directly from Rust through the existing MySQL connection approach. No mirror and no silent fallback. |
| Course-level active/drop decision | Existing planning course-decision flow and `app.plan_course_decision` | Reuse the existing decision mutation. Student options must respect current `ACTIVE`/`DROPPED` decisions. |
| Student-selected elective state | `app.plan_allocation` | Commit student selections into existing allocation statuses; `SELECTED` must be visible to existing planning headcount/report/capacity consumers. |
| Force allocation and release | Existing planning elective operations in `server/service/planning/electives/electiveService.js` | Reuse existing semantics and reason/audit handling; do not implement a competing force-allocation engine in Rust. |
| Publication window and targeting | A child configuration/window attached to existing `plan_cycle.id` | Stores window dates, target batches/students and selection policy. It is not a second plan cycle and is configured from Allocation. |
| Student-facing portal entry | `/electives` | Keep as a public student entry; change its list/query to return only eligible, published windows derived from the existing planning cycle. |

## 3. Correct user journey

```text
Existing Planning cycle creation
          |
          v
Existing Prepare / Setup: cycle config and batches
          |
          v
Existing Allocation: run allocation and produce CORE + ELECTIVE tags
          |
          +--> Allocation screen contains “Student Elective Selection” subpanel
          |       - choose target batch(es) and/or specific students
          |       - configure opening/closing times and credit/count rules
          |       - preview the existing ELIGIBLE tagged options
          |       - publish / pause / close the selection window
          |       - view submissions, credit shortfalls and students needing re-selection
          |       - use existing force-allocation operations
          |
          v
Existing Course Review / drop decisions remain the one source of truth
          |
          v
Student visits /electives and authenticates
          |
          v
Student receives options derived from their existing plan_allocation rows
          |
          v
Student saves/submits; same plan_allocation rows transition to SELECTED
          |
          v
Existing Capacity -> Sectioning -> Faculty -> Final workflow
```

The visual placement of the admin controls must be inside the **Allocation screen**, not a separate `ElectivesStage` destination and not `/course-electives/admin`. The backend may retain an internal `ELECTIVES` stage state because `CAPACITY` depends on it; this internal dependency is not permission to show a standalone screen.

## 4. Prohibited patterns

The implementation must not:

- Add another `PlanCycle` or ask an admin to create a second cycle for electives.
- Ask an admin to re-enter cycle ID, academic year, batch or semester that can be derived from the selected planning cycle and allocation rows.
- Invent a new elective course catalog detached from `plan_allocation`.
- Use the `SELECTED` allocation status as a new choice for the student.
- Use `FROZEN` as an Electives Portal decision.
- Make the portal's independent cycle table the source of academic year/batch/semester/course eligibility.
- Build a separate seat reservation/seat inventory subsystem.
- Change unrelated allocation, course-review, import, or planning semantics as a side effect.
- Delete/rename existing tables or stage keys without a migration/compatibility analysis.

## 5. What may remain a separate service

The Rust microservice and its Node proxy may remain as a technical separation. The error was not “Rust is a separate process”; the error was modeling an independent admin cycle and UI workflow. Rust must attach its selection configuration and submission operations to the current `plan_cycle` and its existing allocation rows.

## 6. Default data rule

For a student option query, filter by the existing planning cycle ID and exact target context, then require:

- `plan_allocation.alloc_class = 'ELECTIVE'`;
- `plan_allocation.status = 'ELIGIBLE'` for a new choice, or a separately rendered `SELECTED` row for the student's saved choice;
- matching canonical student ID, configured batch and term/semester;
- a matching explicit `plan_course_decision.decision = 'ACTIVE'` row for the applicable cycle, batch, normalized semester and course code;
- valid, parsed credits and a current published/open window that includes the student.

A dropped course is immediately unavailable. A missing decision is unresolved, not implicitly active. Normalize codes/semester consistently with existing planning services; do not substitute `area` for `department`.
