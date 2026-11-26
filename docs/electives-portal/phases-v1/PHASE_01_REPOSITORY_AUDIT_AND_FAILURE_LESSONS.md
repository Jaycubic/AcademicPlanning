# PHASE 01 — Repository Audit, Data Ownership and Failure Lessons

**Goal:** freeze the existing system contracts before adding new tables or endpoints. This phase is read-only except for local scratch notes and tests. Do not modify existing MasterClass, Photo, Sports Attendance or Planning code as part of this phase.

## 1. Required repository inventory

Inspect these supplied repositories and record the exact commit/version used by the implementation:

- `Code/`: React app, `src/App.jsx`, `src/pages/MasterClassRegistration.jsx`, `src/pages/PhotoUpload.jsx`, planning elective workflow under `src/pages/planning/workflow/stages/ElectivesStage.jsx`, and `src/services/planning/electivesService.js`.
- `server/`: `app.js`, `routes/masterClassPortalRoutes.js`, `routes/photoPortalRoutes.js`, `routes/planningElectivesRoutes.js`, `controllers/masterClassPortalController.js`, `controllers/photoPortalController.js`, `controllers/planning/electivesController.js`, the Rust proxies `service/rustMasterClassProxy.js` and `service/rustPhotoProxy.js`, models and SQL migrations.
- `rust-planning-service/`: route/config conventions and deployment model. Existing default port in supplied config is 8078; confirm actual host port bindings before choosing a new one.
- `rust-masterclass-service/`: `src/main.rs`, `src/handlers/register.rs`, `src/bin/worker.rs`, `src/ocr.rs`, `src/config.rs`, `src/db.rs`.
- `rust-photo-service/`: `src/main.rs`, `src/handlers/validate.rs`, `src/handlers/upload.rs`, `src/config.rs`, `src/db.rs`.
- Handbook: every PDF page, summarized in `HANDBOOK_76_PAGE_REVIEW.md`.

Never copy values from uploaded `.env` files into documentation, source, screenshots, terminal transcripts or issue comments. If any real secrets are found committed to source/defaults, record the finding without reproducing the value and rotate it through the appropriate deployment procedure.

## 2. Confirm the canonical student record

The supplied Node models expose a promising PostgreSQL identity source:

- `app.student_master`: `cvue_studentno` is text and unique, `email` is non-null, `student_batch`, `withdrawn`, and program metadata exist.
- `app.studentsmajorminor`: contains `student_id`, `email`, `major`, `secondary_major`, `minor`, `degree`, and `batch`.

Before coding, verify the actual schema, uniqueness/case/whitespace normalization and inactive/withdrawn semantics on a read-only staging copy. Keep student IDs as strings end-to-end; do not cast to `i32` because leading zeros/large IDs must not be silently changed. Do not use the legacy MySQL photo data as the elective portal's primary identity source without explicit data-owner approval.

Write an audit note containing: authoritative ID field, authoritative verified email field, status field, student batch/program linkage, behavior for missing/duplicate/mismatched rows, and a plan for reconciling inconsistent records. No student ID or email values should be included in that note.

## 3. Trace the existing tagged-elective source

The current planning workflow has these relevant artifacts in the supplied Node source:

- `app.plan_cycle` / `PlanCycle`
- `app.plan_allocation` / `PlanAllocation`
- `app.plan_course_decision` / `PlanCourseDecision`
- `app.v_plan_course_headcount`
- `service/planning/electives/electiveService.js`
- `pages/planning/workflow/stages/ElectivesStage.jsx`

Observed table contracts:

- `plan_allocation` is student-specific and includes `cycle_id`, `student_id`, `batch`, `academic_year`, `semester_norm`, `course_code`, `credits`, `attribute`, `category`, `alloc_class`, `source_type`, `status`, `conflict_with`, and `locked`.
- `alloc_class` is constrained to `CORE` or `ELECTIVE`.
- Allocation statuses include `ALLOCATED`, `ELIGIBLE`, `SELECTED`, `FORCED`, `BLOCKED_NEGATIVE`, and `REMOVED`.
- `plan_course_decision` uses a scoped key `(cycle_id, batch, semester_norm, course_code)` and decisions `ACTIVE`, `DROPPED`, `FROZEN`.
- The current helper `getStudentElectives` returns elective allocation rows plus the decision value; it does not itself filter away every dropped row. Some course-list queries also rely on a caller-supplied `decision` filter. **Do not reuse those admin list results directly as student options without an explicit Rust-side allowed-status and course-decision filter.**

Build a truth-table fixture covering every allocation status and decision. The Rust repository must expose only eligible, active, in-scope choices. `DROPPED` must never be presented as a choice. `REMOVED` and `BLOCKED_NEGATIVE` must never be presented. `FROZEN` is surfaced in the existing re-selection workflow; its exact business meaning must be confirmed with the planning owner and should be hidden from *new* student choices unless a documented rule says otherwise.

## 4. Source findings: patterns not to copy

See `LEGACY_PORTAL_FAILURE_ANALYSIS.md` for detailed observations. The highest-priority findings are:

1. MasterClass registration includes a synchronous `spawn_blocking` OCR path while the state declares an OCR semaphore; the supplied registration path does not acquire that semaphore before launching OCR. A high request burst can overuse the blocking worker pool.
2. The MasterClass OCR worker selects rows using `FOR UPDATE SKIP LOCKED`, then updates `PROCESSING` in a separate statement after the first statement has completed. In autocommit, the SELECT lock is released at statement end, so two worker processes can race to select the same pending job. The new outbox must atomically claim-and-update jobs in one statement/transaction.
3. The MasterClass UI submits each selected event with one HTTP request in a loop. Failure midway can produce partial server state. Elective selections must be committed as one transaction and one idempotent submit request.
4. Photo uploads are buffered in Node memory and again in Rust; concurrent large images can amplify memory pressure. The Electives Portal accepts small JSON only and must not copy upload-style buffering.
5. Photo portal session checks are tied to a client-IP value. Mobile IP changes/proxy interpretation can produce false session failures. Student verification sessions must not bind rigidly to a mobile client's IP.
6. The photo upload path deletes previous files before successfully writing the replacement, then updates the database separately. That is not an atomic replacement pattern and can lose a previous asset on failure.
7. Both portal routes use special mounting/body-parser handling. Electives requests are small JSON and must have one explicit, tested parser contract rather than inheriting undocumented mount-order assumptions.
8. Sensitive identifiers, email/token-related values and raw personal fields appear in some legacy logs. New logs must be structured and privacy-minimizing.

The supplied files did **not** include a separate `rust-sports-attendance-service` ZIP. The Node sports attendance controller was present. If the dedicated Rust attendance/Tesseract implementation exists elsewhere, inspect it at the start of this phase and add exact findings before using it as evidence; do not infer its exact root cause from MasterClass OCR code.

## 5. Create a verified source map

Deliver `docs/source-map.md` in the implementation repo with:

- actual table/view names and their authoritative meanings;
- source for student email and status;
- source for major/minor/program/degree and batch;
- source for current active tagged-elective candidates;
- source for dropped/removed decisions;
- source for credit load/core credits, prerequisites, timetable conflict and course capacity, each labeled `available`, `not available`, or `requires admin data`;
- the current `app.plan_cycle` eligible statuses and what constitutes a published/usable planning cycle;
- which existing staff/admin authentication contract will be forwarded to Rust and how Rust validates it;
- port/service-name inventory on the target server (`ss -lntp`, systemd unit names and existing PostgreSQL pool configuration), without secrets.

## Acceptance gate

- [ ] Read-only source map approved by the planning/data owner.
- [ ] Candidate query truth table exists for every `alloc_class`, allocation status and course decision.
- [ ] No implementation assumes an unverified course-drop or student-status meaning.
- [ ] Actual Rust Sports Attendance service is inspected if separately available; otherwise the audit notes its absence explicitly.
- [ ] No new runtime route or schema has been deployed yet.
