# AcademicPlanning — Architecture Redesign / 9-Phase Implementation Plan

## 0. Document status

**Status:** Authoritative replacement architecture

**Repository:** `AcademicPlanning`

**Primary implementation artifacts:** existing `Code/`, `server/`, `rust-planning-service/`

**Golden reference:** `Academic Planning AY 2027-28.xlsx`

**Team shape:** 3 engineers × 3 phases each

This document and `PHASE_1...PHASE_9...` are the new implementation plan. They **supersede the previous 15-phase design and Phase 17** for planning-generation architecture.

Do not implement the old phases in sequence and then add these phases on top. That would recreate the complexity this redesign is intended to remove.

The previous phases remain useful as a source of existing models, UI components, workflow logic, reports, and migrations. This document explicitly identifies which pieces are retained and which are retired.

---

# 1. Executive architecture decision

Academic Planning should have two fundamentally different experiences:

1. **Pre-generation:** one simple Generate Plan action. The backend owns the complexity.
2. **Post-generation:** a highly flexible Planning Workspace where human users can safely inspect, batch edit, surgically edit, re-section, assign faculty, apply rules, and review the result.

The system is **not** a machine-learning system. The phrase “learn the rules” means reverse-engineer and encode the deterministic rules currently embodied in the Annexure, allocation tables, previous plans, SectionCoding, existing services, and the manually prepared workbook.

The desired flow becomes:

```mermaid
flowchart LR
    A[Annexure / Course Rule Book] --> G
    B[AnnexureStudentCourses / Demand Ledger] --> G
    C[StudentsMajorMinor / Allocation Context] --> G
    D[Previous Academic Plan] --> G
    E[Plan Settings / Policies] --> G

    G[Direct Plan Generator] --> I[Plan IR]
    I --> R[Rust Deterministic Section Engine]
    R --> I2[Normalized Plan IR]
    I2 --> T[(Single DB Transaction)]

    T --> W[Planning Workspace]
    W --> BE[Batch + Surgical Editing]
    W --> FA[Faculty / Feedback]
    W --> RV[Review / Lock]
    W --> EX[Excel / Reports / Timetable Feed]
```

The critical change is that **the UI does not orchestrate demand → copy-forward → sectioning → validation one step at a time**. Those are backend implementation details inside one `generatePlan()` operation.

---

# 2. The non-negotiable design rules

These rules apply to every phase and override older instructions where they conflict.

### Rule 1 — No planning queue

Planning generation is a direct HTTP request executed on the server process and, where necessary, a direct HTTP call from Node.js to the Rust microservice.

Do not enqueue planning generation in BullMQ. Do not add `PIPELINE_RUN`, `DEMAND_RUN`, `COPYFWD_RUN`, or `SECTIONING_APPLY` jobs for generation.

Queues may still be used for genuinely asynchronous tasks such as notification delivery or large Excel export, but **not for creating the plan**.

### Rule 2 — One backend generation command

The primary command is:

```http
POST /api/planning/cycles/:id/generate
```

The request accepts a small settings override object and returns the completed generation result.

The frontend must never call separate “run demand”, “run copy forward”, and “run sectioning” endpoints during normal planning.

### Rule 3 — No faculty during generation

Generation creates courses, offerings, sections, capacities, ownership snapshots, and section IDs.

Generation does **not** assign Primary Faculty or Secondary Faculty.

`plan_section_faculty` rows are not created unless needed for an explicit TBD placeholder workflow. Prefer no row until a human assignment exists.

### Rule 4 — UI stays simple

The UI should expose only the settings a planner actually needs:

- Academic Year
- source/previous cycle
- default section capacity
- sectioning strategy
- workload credits per faculty
- a small number of optional advanced rules

The UI must not expose implementation concepts such as `demand_handler`, `cohort_year_index`, `owner_resolver`, Rust DTO names, queue names, Redis locks, internal regexes, or raw SQL concepts.

### Rule 5 — Human flexibility comes after generation

The main product value is the workspace after the plan exists.

Users must be able to:

- edit one section
- edit many sections
- change capacity
- re-section/rebalance
- add or cancel sections
- change section IDs
- change remarks
- change Major/Minor attributes
- bulk-assign faculty
- replace faculty
- clear faculty
- filter and preview the affected rows before applying a mass change
- audit what was changed and by whom

### Rule 6 — Server is the rule authority

All complex rules live in backend services. The frontend sends intent, filters, and edits. It does not duplicate planning mathematics.

### Rule 7 — Rust is stateless computation

Rust is a deterministic compute engine. It should receive all relevant inputs explicitly and return a computation result.

Rust must not query or mutate the AcademicPlanning database in the final architecture.

### Rule 8 — Node owns the transaction

Node.js owns the database transaction for generation and editing. Rust never partially commits a plan.

### Rule 9 — Previous plan is a source, not a faculty snapshot

For copy-forward cohorts/programs, the previous plan can provide structure, course rows, sections, capacities, and IDs.

Faculty assignment is never copied automatically into a newly generated cycle.

### Rule 10 — Excel is an output, not an input

The uploaded `Academic Planning AY 2027-28.xlsx` is the golden reference for development/parity testing.

It is not the runtime source of truth.

The runtime source of truth is the database plus the explicit generation rules.

---

# 3. What we learned from the existing implementation

The codebase already contains most of the hard domain pieces needed for this redesign. The problem is primarily orchestration and UX architecture.

Important existing assets to preserve:

| Existing asset | New role |
|---|---|
| `Annexure` | Curriculum/rulebook source |
| `AnnexureStudentCourses` | Demand ledger |
| `StudentsMajorMinor` | Major/minor selection context and allocation provenance |
| `PlanCycle` | Generation/settings/lifecycle container |
| `PlanOffering` | Generated course offering snapshot |
| `PlanSection` | Human-editable section row |
| `PlanSectionFaculty` | Human faculty assignment |
| `SectionCoding` | Section letter source |
| `Faculty`, `Department`, `School`, `Hod`, `Area` | Post-generation ownership/faculty/workflow data |
| `EndTermSemFacultyFeedback` / `PlanFeedbackIndex` | Faculty picker feedback |
| `PlanningGrid` and section-edit components | Post-generation workspace |
| `FacultyPicker` / feedback components | Dean/HOD faculty assignment |
| planning report queries/exporter | Reporting/export foundation |
| Rust sectioning engines | Deterministic section calculation |

The current planning queue and job-polling path should not remain the primary generation path.

A concrete frontend/backend contract mismatch currently exists in the old job path: the backend job response exposes a state field while the frontend hook reads a status field, and the backend worker event is not the same event family the frontend hook listens for. That is enough to make a successful run look inert from the UI. The redesign avoids this entire class of failure by making generation direct and returning a complete result.

There is also a likely schema/engine mismatch around `plan_course_policy.balance`: the existing Rust `apply` path queries `balance`, while the original planning schema shown in the earlier phase set does not establish that field. The new design eliminates Rust-side database queries entirely, so this discrepancy cannot survive into the new contract.

---

# 4. Golden workbook findings that the implementation must reproduce

The uploaded reference workbook is not treated as a runtime source, but it is a crucial acceptance oracle.

Observed reference facts:

- Main sheet: `Academic Planning AY 2027-28`
- Main sheet columns: 20
- Main sheet data rows: **1,799**
- Unique course codes: **909**
- Total section-row credits: **4,537**
- Unique offerings `(Batch, Semester, Course Code)`: **1,160**
- Summary includes school and department totals.
- Faculty sufficiency uses **12 credits per faculty** and produces **383 required faculty** against **204 current faculty**, i.e. **-186 sufficiency**.
- Section capacity is not always 40. Common capacities include 40, 30, 25, 60, 20, 50, 75, and 150, with special/manual cases.
- The workbook contains merged section-letter patterns and other manual structures that cannot be reduced to one fixed “capacity 40” rule.
- The first-year cohorts contain substantial copied-forward structure.
- The workbook contains 107 rows without Section ID, mostly around first-year material; these must not be treated automatically as errors.

The most important sectioning example remains:

```text
Demand = 300
Default capacity = 40
Minimum tail ratio = 0.75

Naive fill:       40,40,40,40,40,40,40,20
Tail is below 75% of 40 (30)
Rebalanced:       40,40,40,40,40,40,30,30
```

This exact rule is already represented in the Rust `FillThenRebalance` engine and should become the canonical implementation.

---

# 5. New lifecycle

Keep the existing database statuses where practical to minimize migration risk, but simplify their user-facing meaning.

| Database state | New meaning in UI |
|---|---|
| `DRAFT` | Cycle exists, no generated plan yet |
| `SECTIONED` | Plan has been generated and is ready for editing/faculty assignment |
| `FACULTY_ENTRY` | Department/HOD/Dean assignment stage |
| `UNDER_REVIEW` | Review/approval |
| `LOCKED` | Finalized |

`DEMAND_READY` can remain for backwards compatibility with old cycles, but no new cycle should require a user to see or operate a separate demand stage.

During a direct generation request the lifecycle is transient:

```text
DRAFT
  -> acquire generation lock
  -> load inputs
  -> build demand + copy-forward IR
  -> Rust section calculation
  -> validate IR
  -> DB transaction
  -> SECTIONED
```

There is no user-visible intermediate state.

---

# 6. Team allocation

## Team A — Engine / Backend Generation

### Phase 1
Direct execution, contract reset, queue removal for planning.

### Phase 2
Deterministic plan generator: Annexure + demand + copy-forward + normalisation.

### Phase 3
Rust stateless section planner + Node integration + golden section tests.

Team A owns the **generation engine**.

---

## Team B — Persistence / Editing / Console

### Phase 4
Plan persistence, summary/statistics, generation result API.

### Phase 5
Surgical editing API, bulk operations, audit/change sets.

### Phase 6
Planning Console redesign and settings UX.

Team B owns the **data mutation and planning management layer**.

---

## Team C — Workspace / Faculty / Final Product

### Phase 7
Planning Grid transformation into a high-flexibility editing workspace.

### Phase 8
Faculty, feedback, HOD/Dean assignment, review workflow.

### Phase 9
Reports, Excel export, timetable readiness, parity tests, hardening, and end-to-end validation.

Team C owns the **human planning experience**.

---

# 7. Dependency / merge order

```mermaid
graph TD
    P1[Phase 1\nContract + Direct Execution] --> P2[Phase 2\nGenerator]
    P1 --> P3[Phase 3\nRust Engine]
    P2 --> P3
    P2 --> P4[Phase 4\nPersistence + Summary]
    P3 --> P4
    P4 --> P5[Phase 5\nSurgical Editing API]
    P4 --> P6[Phase 6\nConsole + Settings]
    P5 --> P7[Phase 7\nGrid Workspace]
    P6 --> P7
    P4 --> P8[Phase 8\nFaculty + Workflow]
    P7 --> P8
    P7 --> P9[Phase 9\nReports + Hardening]
    P8 --> P9
```

Recommended merge order:

```text
A1 -> A2 -> A3
          \      
           -> B4 -> B5 -> B6
                       \     \
                        -> C7 -> C8 -> C9
```

Parallel work is allowed only after the endpoint/data contracts in the preceding phase are frozen.

---

# 8. Old phase disposition

| Old phase | Disposition |
|---|---|
| P1 Foundation | **Superseded as architecture**; keep the planning tables/models already useful |
| P2 Demand/Copy Forward | **Reimplemented inside new Phase 2** |
| P3 Rust Sectioning | **Reimplemented as stateless Rust in new Phase 3** |
| P4 Grid API | **Retained and extended in Phase 5 + Phase 7** |
| P5 Access/Workflow | **Retained; simplified in Phase 8** |
| P6 Faculty/Feedback | **Retained and integrated in Phase 8** |
| P7 UI shell/admin console | **Superseded by Phase 6** |
| P8 Dean/HOD workspace | **Retained and simplified in Phase 8** |
| P9 Reports/export | **Retained/expanded in Phase 9** |
| P10 Guided start API | **Superseded** by one direct generation contract |
| P11 Planning Home / Guided flow | **Superseded** |
| P12 Stabilization/contracts | Folded into every phase; final contract checks in Phase 9 |
| P13 Ownership | Ownership is incorporated into Phase 2 + Phase 6 admin settings |
| P14 Flexible sectioning | Reimplemented more broadly in Phase 5 + Phase 7 |
| P15 Remove Excel / Year 1 seed | Keep **remove runtime Excel dependency**; year-1 becomes deterministic copy-forward |
| P17 Remove Planning Home | Superseded by the new Console UX in Phase 6 |

Do not implement retired queue handlers merely because old phase docs mention them.

---

# 9. New source-of-truth matrix

| Data | Source of truth | Used at generation | Editable after generation |
|---|---|---:|---:|
| Course title/credits | Annexure | Yes | Yes, with controlled manual override |
| Batch / academic year | Cycle + source records | Yes | Yes only through explicit admin operation |
| Major/minor demand | AnnexureStudentCourses | Yes | Not manually edited at section row level |
| Student major/minor selections | StudentsMajorMinor / allocation provenance | Indirectly | No |
| Previous structure | Previous PlanCycle | Yes for copy-forward | Yes post-generation |
| Capacity default | PlanCycle settings | Yes | Yes |
| Course-specific capacity | PlanCoursePolicy | Yes | Yes through settings/admin |
| Section letters | SectionCoding + deterministic rule | Yes | Yes via controlled reletter operation |
| Faculty | Faculty table | No | Yes |
| Faculty feedback | EndTermSemFacultyFeedback / PlanFeedbackIndex | No | Read-only signal in picker |
| Ownership | Annexure + resolved master data + manual owner override | Yes | Yes in admin settings |
| Classroom | ClassroomMaster | No | Future timetable integration |
| Excel | Export artifact | No | N/A |

---

# 10. API contract philosophy

Every planning mutation endpoint must return a predictable envelope:

```json
{
  "data": {},
  "meta": {
    "request_id": "..."
  }
}
```

Every planning error should use:

```json
{
  "error": {
    "code": "PLANNING_INPUT_MISSING",
    "message": "No course allocation exists for AY 2027-28.",
    "details": {}
  },
  "meta": {
    "request_id": "..."
  }
}
```

Frontend code must branch on `error.code`, not on message text.

The direct generation result must include at least:

```json
{
  "cycle_id": 123,
  "status": "SECTIONED",
  "summary": {
    "section_rows": 1799,
    "offerings": 1160,
    "unique_courses": 909,
    "total_credits": 4537,
    "faculty_assigned": 0
  },
  "source_summary": {
    "demand_offerings": 803,
    "copied_forward_offerings": 357,
    "manual_offerings": 0
  },
  "warnings": []
}
```

Do not return BullMQ job IDs for this operation.

---

# 11. Generation algorithm at a glance

```text
1. Validate cycle.
2. Lock cycle for generation.
3. Load the Annexure rules for the target AY.
4. Load allocated student-course demand.
5. Determine cohort year for each batch.
6. For demand-driven cohorts/programs:
      aggregate demand by batch + semester + course_code.
7. For carry-forward cohorts/programs:
      map previous plan to the target batch.
8. Resolve ownership from Annexure/master data, then explicit manual overrides.
9. Resolve effective capacity.
10. Build in-memory Plan IR.
11. Send sectioning inputs to Rust.
12. Receive section sizes + canonical IDs.
13. Merge Rust output into Plan IR.
14. Validate no duplicate course/section keys.
15. Persist offerings and sections in one transaction.
16. Remove/avoid faculty assignments on newly generated rows.
17. Mark cycle SECTIONED.
18. Return summary + warnings.
```

Every step except the Rust calculation is business logic owned by Node.js.

---

# 12. Post-generation editing model

The post-generation API must accept **intent**, not implementation details.

Preferred shape:

```json
POST /api/planning/cycles/123/edits/preview
{
  "scope": "sections",
  "filters": {
    "batch": ["UGLE2026"],
    "semester": ["Sem-3"],
    "course_code": ["ACCT201"]
  },
  "operation": {
    "type": "SET_CAPACITY",
    "value": 35
  }
}
```

The server responds with a count and a sample, then the user confirms:

```json
POST /api/planning/cycles/123/edits/apply
{
  "change_set_id": "...",
  "scope": "sections",
  "filters": {...},
  "operation": {...},
  "reason": "Increase section size for accreditation workshop"
}
```

The backend re-resolves the filter. Never trust the preview's row IDs alone for a mass edit.

---

# 13. UI mental model

The final UI should feel like this:

```text
Academic Planning

[AY 2027-28 ▼]     [Generate / Regenerate Plan]

--------------------------------------------------
Plan generated
1,799 sections · 1,160 offerings · 909 courses
--------------------------------------------------

[ Search courses, batches, faculty ... ] [Filters]

[ Edit capacity ] [ Re-section ] [ Assign faculty ] [ Remark ] [ More ]

□ UGLE2026  Sem-3  ACCT201  A  40  ...
□ UGLE2026  Sem-3  ACCT201  B  40  ...
□ UGLE2026  Sem-3  ACCT201  C  40  ...
...

Click any row → inspector
Select multiple → bulk toolbar

[Apply Rule] → choose filters → preview affected rows → confirm
```

The user should not have to understand how the system got those rows.

---

# 14. Required validation categories

Every implementation phase must include tests for:

- normal case
- empty input
- duplicate input
- invalid cycle state
- permission denial
- concurrent mutation
- partial/missing source data
- service unavailable
- transaction rollback
- special section IDs
- non-default capacities
- merged section letters
- copy-forward edge cases
- “no faculty assigned yet” state

---

# 15. Definition of done for the whole redesign

The redesign is complete only when all of the following are true:

### Generation

- User clicks **Generate Plan** once.
- No planning BullMQ job is created.
- Browser gets an explicit loading state and then a deterministic success/error result.
- Generation creates a populated plan with zero faculty assignments.
- Demand-driven sectioning handles tail rebalancing.
- First-year and non-demand-driven programs are copied from the previous plan according to configured rules.
- Ownership is populated from real master data without importing Excel.

### Editing

- A user can edit one section quickly.
- A user can edit hundreds of sections using filter + preview + apply.
- Re-sectioning works without manual section-by-section work.
- Audit history identifies who changed what.
- Locked plans cannot be mutated.

### Faculty

- HOD/Dean can search faculty.
- Feedback is visible in the picker when available.
- Primary/Secondary and Regular/Visiting are supported.
- Faculty assignment is completely separate from plan generation.

### Reporting

- Summary is generated from live plan data.
- Unique course summary works.
- Faculty sufficiency works.
- Excel output matches the expected workbook layout.
- Reference parity checks can be run in tests.

### Reliability

- Rust endpoint is directly testable.
- Node/Rust contract test catches mismatches.
- A Rust outage fails safely without partial DB writes.
- No generation route depends on Redis.
- No frontend component depends on `job.status`/`job.state` for generation.

---

# 16. Engineer instructions

Each engineer must:

1. Read this overview completely.
2. Read their assigned phase document before touching code.
3. Modify only files listed in the phase unless a listed dependency requires a tiny import/router change.
4. Do not “clean up” unrelated code.
5. Do not rename existing tables/models casually.
6. Do not introduce a second planning data model.
7. Do not implement features from later phases early unless explicitly required by the phase.
8. Run every verification command listed in the phase.
9. Include a PR note containing:
   - changed files
   - migration run
   - tests run
   - exact endpoint smoke results
   - any deviations from the MD
10. If an instruction conflicts with an old phase document, follow this redesign document and note the conflict in the PR.

---

# 17. Final note on the Rust/Node boundary

The most important architectural boundary is:

```text
Node.js:
    domain rules
    source loading
    copy-forward
    demand aggregation
    ownership
    persistence
    audit
    authorization

Rust:
    deterministic mathematics
    section sizing
    section-letter generation
    stateless validation primitives
```

This makes the system easier to debug than the current design where Rust can independently read and mutate planning tables.

The direct call should therefore be boring:

```text
Node builds request
   ↓
HTTP POST /v1/sectioning/plan
   ↓
Rust validates JSON
   ↓
Rust computes sections
   ↓
Rust returns JSON
   ↓
Node validates response
   ↓
Node commits transaction
```

That simplicity is intentional.
