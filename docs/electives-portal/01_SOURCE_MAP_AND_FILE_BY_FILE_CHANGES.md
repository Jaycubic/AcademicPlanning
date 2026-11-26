# 01 — Source Map and File-by-File Change Instructions

This file records source facts from the uploaded archives and tells the coding agent where to work. Paths are repository-relative unless otherwise stated.

## A. React frontend

### 1. `Code/src/pages/planning/workflow/stages/AllocationStage.jsx`

**Observed in source:**
- Component already receives the selected `cycle`, `stage` and `onDataMutated`.
- `cycleId` is derived from `cycle.id`.
- `scopeBatches` is derived from `cycle.config.allocation.batches`.
- Grid filters already include `ALLOCATED`, `ELIGIBLE`, `CONFLICTS`, and `ALL`.
- The allocation-run success summary already reports `elective_tags` (“Core courses allocated and Electives tagged”).
- The current grid has a button/status for “Eligible Electives”; it is part of the existing Planning cycle.

**Required change:**
- Make this the parent screen for all admin elective-selection controls.
- Add an in-screen submenu/tab/section named **Student Elective Selection** (or equivalent) beside the existing allocation table experience. It must inherit `cycle.id`, cycle configuration, selected batch scope and stage state from this component.
- Embed/refactor the existing elective management features from `ElectivesStage.jsx` into this subpanel rather than creating a second cycle page.
- After a student selection changes an allocation, refresh the current allocation rows, elective counts, stage summaries and downstream planning data through `onDataMutated`/existing query invalidation.
- Do not add a second cycle selector/form inside this panel. The selected Planning cycle is already supplied.
- Show a clear disabled/empty state if allocation has not run or the cycle has no in-scope `ELIGIBLE` elective tags.

### 2. `Code/src/pages/planning/workflow/stages/ElectivesStage.jsx`

**Observed in source:**
- This existing component already has tabs for Overview, Courses, Students, Selections, Needs Re-selection, and Credit Shortfall.
- It already calls `electivesService`, shows course decisions/headcounts, and opens `ForceAllocateDrawer`.
- It currently treats both `DROPPED` and `FROZEN` as the dropped count/reselection category in a few UI locations.
- It invokes `workflowStageService.downloadExport(cycleId, 'ELECTIVES')` and uses the `ELECTIVES` stage name for error context.

**Required change:**
- Do not throw away this existing functionality and do not duplicate it in a new screen.
- Refactor it into a reusable embedded panel (for example, `Code/src/components/planning/workflow/allocation/ElectiveSelectionPanel.jsx`) or adapt it so AllocationStage can render it as an internal subpanel.
- Strip the cycle-creation/publishing form from this component; it does not contain that form today, but it currently renders as its own workflow step. Keep the existing course/student/reselection/shortfall/force-allocation capability.
- Remove `FROZEN` from the portal-facing decisions and messaging. Keep unrelated legacy schema behavior intact unless a separate change is approved.
- Ensure its operations inherit the parent `cycle.id`; never load a cycle from a new portal-cycle selector.
- Preserve the internal `ELECTIVES` workflow gate only as needed for backend lifecycle and `CAPACITY` dependencies. It must not remain a separate visible screen.

### 3. `Code/src/components/planning/workflow/PlanningGroupScreen.jsx`

**Observed in source:**
- It separately renders `AllocationStage` when `activeStageKey === 'ALLOCATION'` and `ElectivesStage` when `activeStageKey === 'ELECTIVES'`.
- It selects visible stage definitions from `GROUPS` in `groups.js` and drives stage navigation/start/complete/reopen.

**Required change:**
- `renderStageBody()` must render the integrated elective subpanel only through AllocationStage; remove the independent `ELECTIVES` screen branch from visible navigation.
- Do not simply delete the backend stage key and assume dependencies disappear. The server `CAPACITY` stage currently has `ELECTIVES` as an upstream requirement. Preserve/internalize that status, and update the parent/subpanel lifecycle so it can start/complete/reopen the internal gate without navigating to a dedicated stage route.
- Maintain correct selected planning cycle when navigating/reloading; keep `?cycle=<existing PlanCycle.id>`.
- Add a compatibility redirect for any old `/planning/allocate/electives` route so it lands back on Allocation and opens the subpanel, if appropriate.

### 4. `Code/src/components/planning/workflow/groups.js`

**Observed:** `GROUPS.allocate.stages` currently contains `ALLOCATION`, `COURSE_REVIEW`, `ELECTIVES`, `CAPACITY`; `STAGE_COPY`, `STAGE_NUMBER`, `SLUG_TO_KEY`, and `KEY_TO_SLUG` describe Electives as its own stage.

**Required change:**
- Remove Electives from the visible stage navigation/numbering and present it as a nested Allocation function.
- Preserve URL compatibility maps only if needed for redirects.
- Recalculate visible step numbering without creating a gap.
- Don't alter the server's stage dependency state without the corresponding lifecycle migration/test.

### 5. `Code/src/App.jsx`

**Observed:**
- Public student route `/electives` renders `ElectivesPortal`.
- Protected route `/course-electives/admin` renders `ElectivesPortalAdmin`.
- Planning routes already use `/planning/allocate` and `/planning/allocate/:stage`.

**Required change:**
- Keep `/electives` as the student-facing route.
- Remove the dedicated admin page route/import and any menu/card link to it.
- Redirect `/course-electives/admin` to `/planning/allocate` (ideally opening the Elective Selection subpanel) rather than showing or recreating the old form.
- Check the repository's navigation/sidebar search results for other links to `/course-electives/admin`; update all of them.

### 6. `Code/src/pages/ElectivesPortalAdmin.jsx`

**Observed:** the screenshot corresponds to this separate page. It contains “Create a draft cycle” and independent `planningCycleId`, `academicYear`, `semester`, `batch`, `programLevel`, `department`, `displayTitle`, dates, minimum credits, maximum electives and JSON group-rule inputs. It calls `/admin/cycles` and lists portal cycles.

**Required change:**
- Retire this as a standalone page. Remove its route and navigation references.
- Reuse/rework only the selection configuration and issue-resolution UI that belongs in the AllocationStage subpanel. Do not preserve the `createCycle` call.
- If the old page file is retained temporarily for migration compatibility, it must not be reachable as an independent admin workflow; mark it deprecated and remove it only after imports/routes/tests are updated.

### 7. `Code/src/pages/ElectivesPortal.jsx`

**Observed:** public student page calls `/student/cycles`, selects a portal-cycle UUID, then loads options/submission for that UUID. It already shows base credits, eligible-elective credits, selected elective credits and projected total.

**Required change:**
- Keep its student-facing login/selection experience, responsive design and credit summary.
- Change the cycle-list contract so it receives **existing Planning cycles with an enabled/published selection window** and the student's matching current allocation scope. The returned identifier should be the existing integer `plan_cycle.id` (plus term/window context when required), not an independently created cycle UUID.
- Do not allow a student to choose a different student's batch or a cycle outside their own eligible allocations and published target scope.
- Preserve draft/submit revision/idempotency behavior and the current security hardening in the Rust service, but refactor its keys/queries to the existing planning cycle and term.
- Make saved `SELECTED` rows and new `ELIGIBLE` options visually distinct. Show course credits from planning data and enforce the policy returned by the backend.

### 8. `Code/src/pages/planning/workflow/stages/CourseReviewStage.jsx` and `Code/src/services/planning/reviewService.js`

**Observed:** CourseReviewStage already has Drop/Reactivate UI and calls `reviewService.setDecisions`; its current guards prevent core courses from being dropped.

**Required change:**
- Make elective course drop/reactivation accessible inside the Allocation subpanel by reusing the same mutation contract/validation/audit path. Do not implement a second course-decision store.
- Keep Course Review’s current screen and existing behavior consistent: if an elective is dropped/reactivated from Allocation, Course Review immediately reflects that same `plan_course_decision` state, and vice versa.
- Keep existing core-course drop restrictions. Ensure dropped elective allocations/affected selections are reconciled through the approved shared service transaction/flow.

### 9. `Code/src/services/planning/electivesService.js`

**Observed:** wraps existing Node planning routes under `/cycles/:cycleId/electives/...` for courses, students, force, unforce, release, credit shortfall, needs-reselect, low-enrolment drop and imports.

**Required change:**
- Continue to use these existing services for existing planning elective operations wherever that is the source of truth.
- Add a separate, clearly named client service wrapper for the selection-window/configuration API if the existing service shape cannot express it, but make every call carry the existing `plan_cycle.id`.
- Do not create a duplicate elective allocation API when an equivalent existing route already implements the operation.

### 10. Existing tests

Update/add tests under:
- `Code/src/components/planning/workflow/__tests__/PlanningGroupScreen.test.jsx`
- `Code/src/components/planning/workflow/__tests__/allocation.test.jsx`
- stage/component tests under `Code/src/pages/planning/workflow/stages/__tests__/`

Assertions must prove that Electives is not a visible standalone stage and its admin subpanel appears inside Allocation for the currently selected planning cycle.

## B. Node backend

### 11. `server/server/app.js`

**Observed:** mounts `/api/electives-portal/v1` through `server/routes/electivesPortalRoutes.js` and separately mounts planning routes.

**Required change:**
- Keep the Node route as a public-facing proxy to Rust, with existing Node authentication/admin checks and payload limits.
- Do not create new Planning cycles from Node as an alternative path.

### 12. `server/server/routes/electivesPortalRoutes.js`

**Observed:** proxies `/auth`, `/student` and `/admin` requests to Rust. Admin calls require Node token/admin middleware and a signed staff assertion. Timeout is 10 seconds and body payload is bounded.

**Required change:**
- Preserve these security/proxy controls.
- Replace the admin `POST /cycles` contract with config/window operations under the existing planning cycle, such as `GET/PUT /admin/planning-cycles/:planningCycleId/elective-selection` and explicit publish/pause/resume/close transitions.
- Student endpoints should query published windows scoped to the authenticated student's allocation and profile, with keys derived from `plan_cycle.id` plus term/scope as necessary.
- The Node proxy must not recompute eligibility, credits, or allocation state; Rust/SQL domain queries should own the portal's transaction logic.

### 13. Existing planning routes and services

Reuse, after checking their transaction and authorization semantics:
- `server/server/routes/planningElectivesRoutes.js`
- `server/server/controllers/planning/electivesController.js`
- `server/server/service/planning/electives/electiveService.js`
- `server/server/service/planning/electives/electiveImportService.js`
- `server/server/routes/planningAllocationRoutes.js`
- `server/server/routes/planningReviewRoutes.js`
- `server/server/service/planning/review/courseReviewService.js` (if the current course-review decision mutations are implemented there)
- `server/server/models/planning/PlanCycle.js`
- `server/server/models/planning/PlanAllocation.js`
- `server/server/models/planning/PlanCourseDecision.js`
- `server/server/models/planning/StudentsMajorMinor.js` / profile SQL used by planning.

Important observations: `PlanCycle` already carries JSONB `config`; allocation scope is available as `cycle.config.allocation.batches`; `PlanAllocation` carries `cycle_id`, `student_id`, `batch`, `semester_norm`, `course_code`, `credits`, `department`, `area`, `category`, `attribute`, `alloc_class`, `source_type`, `status`, `selection_id` and audit/timing fields. Use this existing cycle/allocation context.

## C. Rust service and schema

### 14. `rust-electives-service/src/routes/admin.rs`

**Observed:** `POST /admin/cycles` validates an existing `planningCycleId` but creates a new UUID in `app.elective_portal_cycle`; it also creates a policy row and snapshots candidates for one batch/semester.

**Required change:**
- Remove `create_cycle` as the user-facing command.
- Replace it with read/update/publish actions for selection configuration attached to an existing `plan_cycle.id`.
- Derive academic year from `app.plan_cycle`; derive available batches/terms/courses from the current cycle's allocation rows and config.
- Allow a target scope comprising selected existing batch(es) and/or explicit student IDs. Validate that each target actually belongs to the specified planning cycle and term scope.
- Use the existing course decision and allocation data as the authority. Do not build course candidates by copying rows into a portal catalog and then treating the snapshot as current eligibility.

### 15. `rust-electives-service/src/routes/student.rs`

**Observed:** the service lists and loads `app.elective_portal_cycle` rows by a portal UUID. The selection transaction also updates the source `app.plan_allocation` rows to/from `ELIGIBLE` and `SELECTED`, while writing submission revisions/history.

**Required change:**
- Preserve transaction safety, `SERIALIZABLE` behavior or a stronger proven equivalent, row locking, idempotency and submission history.
- Refactor cycle lookup and authorization to use `app.plan_cycle.id`, applicable term, and the active selection configuration/window. No portal-cycle UUID should be required as a second cycle identity.
- Keep the correct `plan_allocation` status transition for student choices and re-check option eligibility and course decision inside the commit transaction.
- Never update an unrelated cycle or a row outside the student's cycle/batch/term/department scope.

### 16. `rust-electives-service/src/domain.rs`

**Observed:** already has `option_is_available` requiring `ELECTIVE`, `ELIGIBLE`, explicit `ACTIVE`, and valid credits; test expects a missing decision to be unavailable.

**Required change:**
- Preserve that policy and expand it to current cycle scope/audience matching.
- Ensure domain rules don't reintroduce `FROZEN` portal semantics.
- Include credit/group/count validation driven by configured policy, and test configurations by program level rather than assuming a fixed global count.

### 17. `rust-electives-service/src/db.rs` and `README.md`

**Observed:** Rust has a PostgreSQL pool and a direct MySQL identity check for `studentdata`; its README explicitly says the identity source is MySQL and the service does not run migrations automatically.

**Required change:**
- Keep direct MySQL identity access; do not implement a PostgreSQL identity mirror.
- Use a string-preserving student identifier path. The Node Sequelize `StudentData` model currently declares `StudentCvueNo` as `INTEGER`, while the Rust implementation checks whether the actual MySQL column is a character type. Preserve exact IDs; the model/schema mismatch must be documented and resolved based on source schema evidence available to the implementer (do not cast IDs blindly).
- Keep manual, reviewed migrations; never execute migrations automatically at service startup.

### 18. `server/db/migrations/20261027_electives_portal.sql`

**Observed:** migration creates `app.elective_portal_cycle` and dependent policy, candidate snapshot, submission, submission item and audit rows keyed to its UUID. This is the current independent portal-cycle design.

**Required change:**
- Refactor the design so publication settings/window and its scope are children of the existing integer `app.plan_cycle.id`; don't make the admin create a separate planning-cycle-like record.
- Because no database access is available, do not assume this migration has or has not been applied. Do not rewrite a migration that may already have been deployed without understanding migration policy. Produce a safe forward-migration/backfill plan for dependent policy, snapshot, submission, item and audit foreign keys and old records. Preserve historical submission/audit rows. Never run it against production.
- The new schema must support targeting multiple existing batches and selected students within the same parent planning cycle/term scope.
