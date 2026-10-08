# PHASE 4 — Plan Persistence, Regeneration Safety, Summary and Generation Result

**Owner:** Team B / Engineer B  
**Dependency:** Phases 1–3  
**Blocks:** Phase 5 editing and Phase 6 console  
**Primary goal:** persist the generated Plan IR atomically, make regeneration safe, and provide the real summary/statistics API that replaces the old spreadsheet-like aggregation gap.

> **Antigravity instruction:** This phase owns the database transaction and the canonical summary queries. Do not build the grid UI yet. Do not reintroduce a planning queue.

---

# 1. Files to create

```text
server/service/planning/generation/planPersister.js
server/service/planning/generation/regenerationGuard.js
server/service/planning/generation/summaryBuilder.js
server/service/planning/generation/planSnapshot.js
server/service/planning/reports/currentPlanSummary.js
server/controllers/planning/generationSummaryController.js
server/routes/planningGenerationSummaryRoutes.js

server/db/planning/007_generation_audit_and_revision.sql

server/service/planning/generation/__tests__/
  planPersister.test.js
  regenerationGuard.test.js
  planSnapshot.test.js
  summaryBuilder.test.js

server/service/planning/reports/__tests__/
  currentPlanSummary.test.js
```

---

# 2. Files to modify

```text
server/models/planning/PlanCycle.js
server/models/planning/PlanOffering.js
server/models/planning/PlanSection.js
server/models/planning/PlanAuditLog.js
server/models/planning/index.js
server/controllers/planning/reportController.js
server/routes/planningReportRoutes.js
server/service/planning/auditLogger.js
server/service/planning/reports/summaryQueries.js
server/service/planning/reports/uniqueCourses.js
server/service/planning/reports/sufficiency.js
server/service/planning/generation/planningGenerationOrchestrator.js
```

---

# 3. Migration 007 — generation revision/audit support

Create:

```text
server/db/planning/007_generation_audit_and_revision.sql
```

Add only fields that support safe generation/editing:

### `app.plan_cycle`

Add:

```sql
generation_version INTEGER NOT NULL DEFAULT 0
```

Increment every successful generation and every full-plan regeneration.

### `app.plan_offering`

Add:

```sql
revision INTEGER NOT NULL DEFAULT 0
```

### `app.plan_section`

Add:

```sql
revision INTEGER NOT NULL DEFAULT 0
```

### `app.plan_audit_log`

Add:

```sql
change_set_id UUID NULL,
reason TEXT NULL,
operation_type TEXT NULL,
metadata JSONB NOT NULL DEFAULT '{}'::jsonb
```

Create:

```sql
CREATE INDEX ... ON app.plan_audit_log(change_set_id);
```

Do not use a trigger to automatically increment `revision` in this phase. Application services must increment it intentionally so tests are deterministic.

---

# 4. Sequelize model updates

Update:

```text
PlanCycle.js
PlanOffering.js
PlanSection.js
PlanAuditLog.js
```

Expose the new fields and keep snake/camel mapping consistent with the existing models.

Do not rename existing attributes.

---

# 5. Plan persister

## `planPersister.js`

Implement:

```js
async function persistPlanIR({ plan, context, transaction })
async function replaceGeneratedPlan({ cycleId, plan, transaction })
async function upsertOfferings({ cycleId, offerings, transaction })
async function insertSections({ offeringIdMap, offerings, transaction })
async function clearGeneratedFaculty({ cycleId, transaction })
async function markCycleGenerated({ cycleId, summary, transaction })
```

### Required transaction semantics

Everything runs in the same transaction:

```text
lock cycle
 -> delete/soft-cancel old generated sections/offerings if regeneration
 -> insert/update offerings
 -> insert sections
 -> ensure no faculty rows remain on regenerated sections
 -> update generation_version
 -> status = SECTIONED
 -> audit generation
 -> commit
```

If any insert fails, everything rolls back.

---

# 6. Never partially regenerate

When `force=true`, generation must not do:

```text
DELETE old plan
CALL Rust
INSERT new plan
```

outside one transaction.

The operation must be:

```text
BEGIN
  lock
  validate incoming plan
  remove old generated state
  insert new state
  commit
```

If Rust fails before the write phase begins, there is no need to remove existing rows at all.

Therefore the orchestrator should calculate/validate the entire new Plan IR **before** calling `replaceGeneratedPlan()`.

---

# 7. Preserve manually edited plans

A generated cycle can become human-edited.

For safety:

```text
DRAFT -> generate allowed
SECTIONED -> normal edits allowed
FACULTY_ENTRY -> normal edits allowed
UNDER_REVIEW -> generation blocked, limited review operations only
LOCKED -> all mutations blocked
```

For regeneration:

```text
Only DRAFT or SECTIONED/FACULTY_ENTRY with explicit force=true
and admin-level permission.
```

Before replacement, store a regeneration audit record containing:

```text
cycle_id
generation_version_before
generation_version_after
actor
reason
old_summary
new_summary
```

Do not attempt to preserve manual row-level edits while regenerating in this phase. Regeneration is an explicit destructive replacement action; the UI must make that clear in Phase 6.

---

# 8. Plan snapshot

## `planSnapshot.js`

Implement:

```js
async function buildPlanSnapshot(cycleId, { transaction } = {})
```

The snapshot is a lightweight JSON summary, not a duplicate of every row.

Include:

```json
{
  "section_rows": 1799,
  "offerings": 1160,
  "unique_courses": 909,
  "total_credits": 4537,
  "faculty_assigned": 0,
  "source_counts": {
    "DEMAND": 0,
    "COPY_FORWARD": 0,
    "MANUAL": 0,
    "XLSX": 0
  }
}
```

This snapshot is for audit/logging and response metadata only.

---

# 9. Canonical current summary

The existing `annexureStudentCoursesStatsController.js` is not sufficient for the generated plan summary. Do not patch it into becoming the planning summary.

Create:

```text
server/service/planning/reports/currentPlanSummary.js
```

Implement:

```js
async function getCurrentPlanSummary(cycleId, options = {})
async function getSchoolSummary(cycleId, options = {})
async function getDepartmentSummary(cycleId, options = {})
async function getUniqueCourseSummary(cycleId, options = {})
async function getSectionSummary(cycleId, options = {})
async function getGenerationSourceSummary(cycleId)
```

These queries use `plan_section` + `plan_offering`, not `annexurestudentcourses`.

---

# 10. Summary metrics

`getCurrentPlanSummary()` must return:

```text
academic_year
section_rows
offerings
unique_courses
total_credits
active_sections
cancelled_sections
capacity_total
enrolled_total
demand_coverage_percent
faculty_assigned
faculty_unassigned
owner_unresolved
remark_count
locked_sections
```

Use `ACTIVE` section status in default counts.

Do not count cancelled sections as active planning rows.

---

# 11. School summary

Return rows like:

```json
{
  "school": "Faculty of Business",
  "section_rows": 464,
  "credits": 1157,
  "unique_courses": 0,
  "active_sections": 464,
  "capacity": 0,
  "enrolled": 0
}
```

The `unique_courses` column may be added by a separate query if the grouping is ambiguous; do not produce a misleading value.

The reference workbook gives the known school totals:

```text
Business                         464 rows / 1157 credits
Communication                   264 / 644
Computing and Data Sciences     105 / 315
Design, Art and Performance     209 / 523
Liberal Education               757 / 1898
Grand total                    1799 / 4537
```

Use these as parity expectations in tests, not hard-coded output values.

---

# 12. Department summary

Implement department aggregation based on the `department` snapshot on `PlanOffering`.

Required columns:

```text
department
section_rows
credits
unique_courses
active_sections
capacity
enrolled
```

Ensure null/empty departments are grouped as:

```text
Unassigned
```

rather than disappearing.

---

# 13. Unique course summary

A unique course means unique `course_code`, not unique offering.

Return:

```text
course_code
course_title
credits
area
department
school
```

For department-level summary, count the course code once within the selected reporting scope.

The golden reference contains 909 unique course codes in the full plan.

---

# 14. Faculty sufficiency

Update `sufficiency.js` to use generated plan credits.

Default formula:

```text
required_faculty = ceil(department_credits / workload_credits_per_faculty)
```

Default workload:

```text
12 credits/faculty
```

Current strength comes from the Faculty master table using existing `isActiveToken()` semantics.

Return:

```text
department
credits
required_faculty
current_faculty
sufficiency = current - required
```

Golden full-plan expectation:

```text
total credits = 4537
required faculty = 383
current faculty = 204
sufficiency = -186
```

Do not hard-code these values.

---

# 15. Summary route

Create:

```text
GET /api/planning/cycles/:id/summary
GET /api/planning/cycles/:id/summary/schools
GET /api/planning/cycles/:id/summary/departments
GET /api/planning/cycles/:id/summary/unique-courses
GET /api/planning/cycles/:id/summary/sufficiency
```

Reuse existing report permission gates.

Return consistent envelope:

```json
{
  "data": {...},
  "meta": {
    "cycle_id": 123,
    "generated_at": "..."
  }
}
```

---

# 16. Generation response integration

Modify `generationController.js` / orchestrator so the successful response uses the same `currentPlanSummary` query logic or the same summary builder used by reports.

Do not maintain two separate formulas for:

```text
section count
unique courses
credits
faculty assignment
```

The generator response and the Reports tab must agree.

---

# 17. Ownership/attribute flags

The summary should also expose warning counts:

```text
owner_unresolved
missing_section_id
capacity_override
manual_edits
```

These are warning counts, not blockers unless business rules say otherwise.

---

# 18. Audit logging

Update `auditLogger.js` with:

```js
async function logGeneration({ cycleId, actor, transaction, before, after, reason })
async function logChangeSet({ cycleId, changeSetId, actor, operationType, reason, affectedCount, metadata, transaction })
```

Generation audit entries must identify:

```text
GENERATE_PLAN
REGENERATE_PLAN
```

Use `operation_type` instead of overloading a generic action string.

---

# 19. Regeneration guard

## `regenerationGuard.js`

Implement:

```js
function assertCanGenerate(cycle)
function assertCanRegenerate(cycle, { force, actor })
function assertNotLocked(cycle)
```

Rules:

```text
DRAFT -> generate
SECTIONED -> regenerate only force=true + privileged user
FACULTY_ENTRY -> regenerate only force=true + privileged user
UNDER_REVIEW -> reject
LOCKED -> reject
```

Return `409 CYCLE_LOCKED_OR_UNDER_REVIEW` for blocked mutation rather than generic 500.

---

# 20. Database write strategy

Offerings:

- use bulk create/upsert where safe
- preserve deterministic IDs only through newly inserted rows; do not require same PKs across generation

Sections:

- insert after offering IDs are known
- batch insert where possible
- never issue one INSERT per section if Sequelize bulkCreate can be used safely

Faculty:

- no faculty rows inserted during generation

Audit:

- one generation-level audit record
- detailed row-level changes may be added in Phase 5 for manual edits

---

# 21. Performance requirements

The generated reference plan is approximately 1,800 section rows.

Persisting the entire plan should require a small number of bulk database statements, not thousands of round trips.

Target:

```text
single generation DB write transaction < 5 seconds on normal development hardware
```

Do not fail the phase if real production hardware is slower, but investigate N+1 SQL immediately.

---

# 22. Tests

### Persistence

- empty plan persists successfully only if explicitly allowed
- generated plan inserts correct number of offerings/sections
- faculty remains zero
- transaction rollback leaves prior plan untouched
- generation version increments once

### Regeneration

- locked cycle rejects
- under-review rejects
- sectioned + force false rejects if plan already exists
- sectioned + force true succeeds only for permitted actor

### Summary

Use fixture data to test:

```text
1799 section rows
909 unique course codes
4537 credits
```

Test department and faculty sufficiency formulas.

---

# 23. Verification

```bash
cd server
npm test -- planPersister
npm test -- currentPlanSummary
npm test -- sufficiency
```

SQL sanity check:

```sql
SELECT count(*) FROM app.plan_section WHERE cycle_id = <ID> AND status = 'ACTIVE';
SELECT count(DISTINCT course_code) FROM app.plan_offering WHERE cycle_id = <ID> AND status = 'ACTIVE';
SELECT COALESCE(sum(credits),0) FROM app.plan_section s JOIN app.plan_offering o ON o.id=s.offering_id WHERE s.cycle_id=<ID> AND s.status='ACTIVE';
```

The three totals returned here must agree with the summary API.

---

# 24. Acceptance criteria

- [ ] Generated plan is committed atomically.
- [ ] A failed generation cannot leave half of the new plan in DB.
- [ ] Regeneration has an explicit guard.
- [ ] Generation version exists and increments.
- [ ] Manual faculty rows are not created by generation.
- [ ] Summary is generated from plan tables.
- [ ] School/department/unique course/sufficiency endpoints work.
- [ ] Golden aggregate values can be asserted in tests.
- [ ] Phase 5 can perform edits using `revision` and `change_set_id`.
