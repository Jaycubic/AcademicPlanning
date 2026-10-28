# Electives Portal Phase 1: Repository Source Map

## Audit status

- Phase: 1 — repository audit and failure lessons.
- Audit type: read-only source audit; no application code or existing user changes were modified.
- Repository revision inspected: `8183e6c46b2938e97763a7a9d8d2d957903b4c6a`.
- The working tree was already modified when this audit began. The planning UI changes in `Code/src/components/planning/workflow/PlanningGroupScreen.jsx`, `Code/src/pages/planning/PlanningWorkflow.jsx`, and the planning stage files, plus the untracked `ReopenStageDialog.jsx`, `planningToast.js`, and `ElectivesPortal_Implementation_Phases_v1/` directory, were preserved. This map describes the current checked-out source, including those existing edits where inspected.
- The original handbook PDF referenced by the supplied phase materials was not found in the repository. `ElectivesPortal_Implementation_Phases_v1/HANDBOOK_76_PAGE_REVIEW.md` is a prior review, not independent evidence from the original handbook.

The source map is complete for repository evidence. The owner has closed Phase 1 and authorized Phase 2. Live schema/data and production-host facts remain unverified and must be checked in their respective implementation/deployment gates; they do not reopen the owner decisions.

The owner decisions supplied on 2026-10-27 supersede conflicting provisional assumptions below and in the phase guides. The consolidated Phase 2 domain contract is [electives-portal-domain-contract.md](./electives-portal-domain-contract.md).

## Repository and service inventory

The repository contains the Node application and `Code/`, plus `rust-planning-service/`, `rust-masterclass-service/`, `rust-photo-service/`, and `rust-sports-attendance-service/`. Deployment unit files are present for these Rust services. Their presence and source defaults do not prove which units, ports, database pools, or revisions are running in production; this Windows workspace cannot inspect the production host.

| Service | Source-configured default | Relevant source behavior | Deployment verification |
|---|---:|---|---|
| Rust Planning | `8078` | Internal planning API; not a student elective portal | Unit file exists; live binding/process not verified |
| Rust Photo | `8086` | Separate photo portal and student identity path | Unit file exists; live binding/process not verified |
| Rust MasterClass | `8087` | Registration and OCR worker paths | Service and worker unit files exist; live process/config not verified |
| Rust Sports Attendance | `8088` | Internal-key-protected status/trigger API and scheduled attendance rebuild | Unit file exists; live binding/process not verified |

No `.env` file or secret value was read for this audit.

## Candidate source map

| Concern | Source evidenced in repository | What it establishes | What it does not establish |
|---|---|---|---|
| Student account identity | Owner designates the existing MySQL `studentdata` table. `server/models/StudentData.js` maps `StudentCvueNo` to the column `Student Cvue No.` and `EmailID` to `Email ID`. | The application has a MySQL Sequelize connection in `server/config/database.js` and a model for the designated identity table. The canonical ID is `Student Cvue No.` and the verification address is `EmailID`; `student_master` is not a fallback. The owner says withdrawn students are removed from the source and status/withdrawal fields are ignored for portal eligibility. | The model declares `StudentCvueNo` as nullable `INTEGER` and `EmailID` as nullable `STRING`; it declares no uniqueness constraint for the student number. Live types, uniqueness, leading-zero behavior, email quality, and exact column mapping remain unverified. The integer mapping is a leading-zero/exact-identity risk requiring verification before use. |
| Major/minor profile | Owner designates `app.studentsmajorminor`, modeled by `server/models/StudentsMajorMinor.js`, as the authoritative academic-profile source used by allocation. It includes `student_id`, email, batch, major, secondary major, minor, and discipline fields. | The owner specifies canonical-ID matching; no profile fallback or silent duplicate selection is allowed. | Live uniqueness, ID type/leading-zero behavior, match rate, and missing/duplicate/mismatched profiles remain unverified. |
| Planning cycle | `server/models/planning/PlanCycle.js` models `app.plan_cycle`; statuses include `DRAFT`, `DEMAND_READY`, `SECTIONED`, `FACULTY_ENTRY`, `UNDER_REVIEW`, and `LOCKED`; cycles have both `academic_year` and `annexure_academic_year`. | Current planning lifecycle and cycle/Annexure year fields. Workflow guards prevent edits to locked or baseline cycles; regeneration has additional guards. Owner requires a separate explicit administrator cycle publication and configured opening/closing times. | No cycle publication model currently exists in the inspected source. The cycle-to-cycle linkage must be added without treating a planning lifecycle status as publication. |
| Planned course/student relationship | `server/models/planning/PlanAllocation.js` models `app.plan_allocation`, keyed by cycle, student, and Annexure row in the model index. It records batch, academic year, semester, course, `department`, `area`, `alloc_class`, `source_type`, status, and conflicts. | This is the current planning allocation source for course/student demand. Its allocation status values are `ALLOCATED`, `ELIGIBLE`, `SELECTED`, `FORCED`, `BLOCKED_NEGATIVE`, and `REMOVED`. | Model declarations alone do not prove production constraints, that these rows represent actual registration, or that every row is a portal choice. |
| Course decisions | `server/models/planning/PlanCourseDecision.js` models `app.plan_course_decision`, unique by cycle, batch, normalized semester, and course code; the legacy planning model also allows `FROZEN`. | Portal rules require an explicit `ACTIVE` decision. `DROPPED` is hidden and rechecked at relevant commits; a missing decision means unavailable and must be flagged for administrator resolution. Portal semantics do not use `FROZEN`. | Do not alter unrelated legacy planning behavior or rewrite the existing planning schema without separate approval. Live decision rows remain unverified; portal drop integration must retain audit history. |
| Department and course metadata | `plan_allocation` stores both `department` and `area`; the headcount view groups by course and exposes both fields. | Department is available as a distinct field and can be used as the department filter source. | The authoritative department/course catalog and normalization rules have not been compared against the live Annexure. Never substitute `area` for `department` without approval. |
| Course headcount | `server/db/migrations/workflow_v2/006_headcount_view.sql` defines `app.v_plan_course_headcount`; it counts distinct students for `ALLOCATED`, `SELECTED`, and `FORCED` statuses by cycle, batch, semester, and course. | A candidate course-code headcount exists; it is a distinct-student count within the view’s grouping. | The view has no join to `plan_course_decision`, despite its comment saying dropped/frozen courses are omitted. Consumers must apply the decision filter themselves. Department-wide student totals must also use distinct student IDs across courses, not sum per-course headcounts. |
| Elective administrative API | `server/routes/planningElectivesRoutes.js` and `server/service/planning/electives/electiveService.js` expose current planning elective course/student operations. Routes use `validateToken`; mutations use `requireAdmin`. | Existing planning API contracts and staff/admin protections. `getStudentElectives` is keyed by a supplied student ID; it is not a self-scoped student portal API. | It does not provide a complete portal eligibility contract. Its student rows include planning allocations and decisions rather than a verified student-facing option set. |
| Spreadsheet import eligibility | `server/service/planning/electives/electiveImportService.js` accepts an import row when there is an `ELIGIBLE` or `SELECTED` allocation for that student/course/semester, and rejects `DROPPED` or `FROZEN` decisions. | This is legacy import behavior only. Owner portal rule supersedes it: only `ELIGIBLE` elective allocations are new options; `SELECTED` is an existing saved choice, not another option; portal rules do not use `FROZEN`. | Do not change the legacy importer or planning decision schema as a side effect of the portal. The portal must implement its own approved contract and recheck `DROPPED` at each relevant commit. |
| Existing portal routing | `server/app.js` mounts Photo and MasterClass portal routes before global body parsers. Planning elective routes are separate and token-protected. | Existing Node routing and body-parser conventions; the existing portals are separate product flows. | No dedicated student Electives Portal route or submission lifecycle was identified in the inspected route map. |
| Timetable conflicts | Planning generates section/timetable data in the planning workflow. | Planned schedule information exists in the planning system. | No verified source for a student's actual, current registered timetable was established. Planned sections must not be presented as confirmed enrollment conflicts without a verified registration source and policy. |
| Capacity/seat availability | Planning exposes course headcount and capacity review workflows. | Planning can report planned demand/capacity inputs. | No verified seat-reservation or real-time student enrollment capacity contract was established. A planned headcount is not proof of available seats. |
| Prerequisites | No authoritative prerequisite source and validation contract was verified in this source audit. | None sufficient for a portal allow/deny decision. | Owner/data-source confirmation is required; do not infer eligibility from missing prerequisite rows. |
| Handbook/policy | `ElectivesPortal_Implementation_Phases_v1/HANDBOOK_76_PAGE_REVIEW.md` is available. | A prior summarized handbook review is present. | The source PDF is absent, so the review and any policy derived from it have not been independently checked against the handbook. |

## Allocation and decision truth-table fixture

This table reproduces the **current spreadsheet-import validator**, not an approved student portal policy. It covers every model allocation status against each course decision. “No decision” means no `plan_course_decision` row was found.

| `alloc_class` | Allocation status | No decision | `ACTIVE` | `DROPPED` | `FROZEN` | Current import interpretation |
|---|---|---:|---:|---:|---:|---|
| `CORE` | Any allocation status | No | No | No | No | Import validator is for elective selections; core rows are not accepted as elective import choices. |
| `ELECTIVE` | `ALLOCATED` | No | No | No | No | Not accepted by the import validator’s `ELIGIBLE`/`SELECTED` gate. |
| `ELECTIVE` | `ELIGIBLE` | Yes | Yes | No | No | Accepted unless the course is dropped or frozen. |
| `ELECTIVE` | `SELECTED` | Yes | Yes | No | No | Accepted unless the course is dropped or frozen. |
| `ELECTIVE` | `FORCED` | No | No | No | No | Not accepted by the import validator’s `ELIGIBLE`/`SELECTED` gate. |
| `ELECTIVE` | `BLOCKED_NEGATIVE` | No | No | No | No | Not accepted by the import validator. |
| `ELECTIVE` | `REMOVED` | No | No | No | No | Not accepted by the import validator. |

**Important boundary:** this fixture describes only the existing import path and is not the portal truth table. The updated owner instruction resolves portal scope to electives only, new choices from `ELIGIBLE` rows only, and `SELECTED` as an existing saved choice. Portal behavior must not use `FROZEN`; retain the legacy value and behavior outside the portal unless separately approved. The new portal must not treat a planning allocation or an import acceptance as actual student registration.

## Behavior and consistency findings

1. The headcount view’s documentation says it omits dropped/frozen courses, but its SQL does not join `plan_course_decision`. A caller that reads the view without an explicit decision filter can therefore include those courses.
2. The course-level headcount is distinct within each course grouping. Department-wide student totals need a separate distinct-student aggregation scoped to the selected cycle, department, and any approved term/status filters; summing course headcounts will double-count students.
3. Planning distinguishes `department` from `area` in allocation data. The live Annexure mapping still needs staging verification.
4. Planning locks cycles for editing but has not established a student-facing “published” state. The owner resolves the portal lifecycle requirement by requiring explicit administrator publication; an actual publication mechanism/model and its connection to cycle selection still need design and approval.
5. Student master identity and major/minor profile are separate modeled sources. The owner designates MySQL `studentdata` for canonical ID/email and `studentsmajorminor` for academic profile, with no silent `student_master` fallback. Actual identity mapping, unmatched/duplicate handling, and profile consistency still require staging verification.
6. Existing Photo and MasterClass portals have specific routing/body-parser constraints. Their flows should be used as implementation references only where appropriate; they do not prove that the Electives Portal should share their identity, session, or upload behavior.
7. Rust Sports Attendance has internal-key middleware on its sensitive API and a Redis lock around scheduled generation. Its per-student trigger path calls the rebuild routine directly; the scheduler lock alone does not establish serialization with manual triggers. This is a separate service and is not an elective-portal eligibility source.
8. Rust MasterClass has a separate worker that claims OCR work with `FOR UPDATE SKIP LOCKED` and invokes blocking OCR through `spawn_blocking`; the registration handler also has an OCR `spawn_blocking` path. Its OCR semaphore is defined in handler state, but this audit did not establish that every OCR path acquires it. This is a separate service and unrelated to elective policy.

## Required staging and owner decisions before implementation

### Staging/database evidence

- Inspect the live schema (read-only) for the actual columns, indexes, uniqueness, nullability, and constraints of `student_master`, `studentsmajorminor`, `plan_cycle`, `plan_allocation`, and `plan_course_decision`.
- Inspect MySQL `studentdata` read-only for the actual type and values of `Student Cvue No.` and `Email ID`, uniqueness, leading zeros, nulls/invalid emails, and update/deletion behavior. Compare canonical IDs to `studentsmajorminor.student_id`; report missing, duplicate, and mismatched identity/profile records. The owner directs the portal to ignore status/withdrawal fields and states that withdrawn students are removed from the source. Do not use `student_master` as a fallback.
- Verify the actual data behind `v_plan_course_headcount`, including courses with `DROPPED`/`FROZEN` decisions and rows in each allocation status.
- Identify the approved current-registration source for existing courses and actual schedules. Prerequisite/timetable checks remain unenforced until their authoritative sources and policies are verified.
- The owner has specified no separate seat-reservation subsystem. Planning headcounts are reporting inputs, not seat reservations or an official registration guarantee.
- On the production host, record (read-only) which service units/processes are active, their bound addresses/ports, health responses, and configured pool limits. Repository defaults and deployment files are not live-host evidence.
- The original handbook PDF was not found. Use the owner-provided screenshot only as evidence for what it visibly depicts; it does not prove unstated policies or rules for other cohorts/programs.
- Use direct MySQL access from the Rust service with an appropriately restricted identity principal; no PostgreSQL mirror or synchronization mechanism is to be created.

### Owner approvals

- Cycle publication permissions and detailed admin UX are implementation design items under the resolved requirement for explicit administrator publication and open/close times.
- The initial 18-credit minimum and separate UG, BDes, PG, and MSc policy defaults are owner-specified cycle policy, not a universal handbook claim. Administrators configure permitted elective counts.
- Course-drop invalidation and audit-preserving allocation updates are specified in the Phase 2 domain contract. There is no seat reservation to release.
- Prerequisite/timetable checks remain unenforced until authoritative sources and policies are verified.
- Privacy, retention, audit access, and support operations require definition in their implementation/release phases.

## Phase 1 gate

Phase 1 is closed by the owner. The owner supplied and authorized the Phase 2 domain decisions, which are recorded in [electives-portal-domain-contract.md](./electives-portal-domain-contract.md). No live DB or production-host access was available, so schema/data and deployment details remain unverified implementation/release checks. No PostgreSQL mirror or seat-reservation system is required or proposed.
