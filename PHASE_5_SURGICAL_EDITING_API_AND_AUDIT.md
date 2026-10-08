# PHASE 5 — Surgical Editing API, Batch Rules, Re-Sectioning and Audit

**Owner:** Team B / Engineer B  
**Dependency:** Phase 4  
**Blocks:** Phase 7 Grid  
**Primary goal:** make the generated plan highly editable without moving complex rules into the browser.

> **Antigravity instruction:** This phase is the core of the “smooth after planning” philosophy. The API must let the UI describe *what the planner wants changed*, while the backend resolves the affected rows, validates the operation, executes it transactionally, and records the change.

---

# 1. Files to create

```text
server/service/planning/editing/editService.js
server/service/planning/editing/editSelectors.js
server/service/planning/editing/editOperations.js
server/service/planning/editing/editValidators.js
server/service/planning/editing/changeSetService.js
server/service/planning/editing/resectionService.js
server/service/planning/editing/mergeService.js
server/service/planning/editing/reletterService.js
server/service/planning/editing/__tests__/*.test.js

server/controllers/planning/editController.js
server/routes/planningEditRoutes.js
```

---

# 2. Files to modify

```text
server/controllers/planning/sectionController.js
server/controllers/planning/offeringController.js
server/controllers/planning/facultyController.js
server/controllers/planning/workflowController.js
server/service/planning/auditLogger.js
server/models/planning/PlanAuditLog.js
server/models/planning/PlanSection.js
server/models/planning/PlanOffering.js
server/models/planning/index.js
```

Existing section PATCH endpoints may remain for backwards compatibility, but the new UI must use `edits/preview` + `edits/apply` for bulk operations and the new editing service for single operations where possible.

---

# 3. Editing contract

## Preview

```http
POST /api/planning/cycles/:id/edits/preview
```

Request:

```json
{
  "scope": "sections",
  "filters": {
    "batch": ["UGLE2026"],
    "semester": ["Sem-3"],
    "course_code": ["ACCT201"],
    "section_id": [],
    "department_id": [],
    "school_id": [],
    "owner_status": "ALL",
    "faculty_status": "ALL",
    "status": "ACTIVE"
  },
  "operation": {
    "type": "SET_CAPACITY",
    "value": 35
  }
}
```

Apply:

```http
POST /api/planning/cycles/:id/edits/apply
```

The apply request must contain the same selector and operation plus:

```json
{
  "change_set_id": "uuid",
  "reason": "Increase capacity for workshop"
}
```

The server **re-runs the selector**; it does not trust a client-supplied list of IDs for mass changes.

---

# 4. Selector design

## `editSelectors.js`

Implement:

```js
async function resolveSectionSelector({ cycleId, filters, transaction })
async function resolveOfferingSelector({ cycleId, filters, transaction })
function normalizeFilters(filters)
function buildSectionWhere(filters)
function buildOfferingWhere(filters)
```

Supported filters:

```text
batch[]
semester[]
course_code[]
department_id[]
school_id[]
area[]
section_id[]
section_letter[]
faculty_id[]
faculty_status
owner_status
locked
status
source
has_remark
```

Every filter must be optional.

Never interpolate filter values directly into SQL. Use replacements/bind parameters.

---

# 5. Selection safety

A selector that resolves zero rows returns a valid preview:

```json
{
  "matched_count": 0,
  "sample": [],
  "warnings": [
    { "code": "NO_MATCHES", "message": "No sections matched the selected filters." }
  ]
}
```

Do not throw a generic error.

A selector that resolves more than 500 rows should return the count plus a small sample, not all rows.

The server must never send 500+ full records just to render a preview.

---

# 6. Operation whitelist

In `editOperations.js`, define exactly these operation types for Phase 5:

```text
SET_CAPACITY
REBALANCE_SECTIONS
ADD_SECTION
CANCEL_SECTION
RESTORE_SECTION
SET_SECTION_ID
RELETTER_SECTIONS
MERGE_SECTIONS
UNMERGE_SECTION
SET_REMARK
CLEAR_REMARK
SET_MAJOR_ATTRIBUTE
SET_MINOR_ATTRIBUTE
LOCK_ROWS
UNLOCK_ROWS
```

Faculty operations can be added to this common mechanism in Phase 8, but do not duplicate them in two services.

---

# 7. Operation interface

Every operation implements:

```js
{
  type,
  validate({ targets, value, context }),
  preview({ targets, value, context }),
  apply({ targets, value, context, transaction })
}
```

Do not implement arbitrary dynamic JavaScript expressions from the client.

There must be a fixed server-side whitelist.

---

# 8. `SET_CAPACITY`

Implement:

```js
async function setCapacity({ sectionIds, capacity, transaction, context })
```

Rules:

- capacity 1..1000
- locked rows require privileged permission or explicit unlock operation first
- revision is incremented
- source changes to `MANUAL`
- audit the old and new values

Do not automatically change section count in `SET_CAPACITY`.

If the user wants capacity + rebalancing, use `REBALANCE_SECTIONS`.

---

# 9. `REBALANCE_SECTIONS`

Implement in `resectionService.js`:

```js
async function previewResection({ offeringIds, requestedCapacity, strategy, transaction })
async function applyResection({ offeringId, requestedCapacity, strategy, transaction, context })
async function rebalanceOfferingSections({ offering, sections, capacity, strategy, context })
```

This service should call the same pure sectioning calculator used by generation (preferably a local pure function or the Rust endpoint).

Important:

- input is one offering at a time internally
- operation can target many offerings in one batch
- each offering gets its own independent resection plan
- existing manually assigned faculty should not be silently reassigned to new section IDs

When structure changes and faculty exists:

Return a preview warning:

```text
FACULTY_ASSIGNMENTS_WILL_CHANGE
```

The apply endpoint must require explicit confirmation flag:

```json
"confirm_side_effects": ["FACULTY_ASSIGNMENTS_WILL_CHANGE"]
```

This prevents accidental loss of faculty assignments.

---

# 10. Add/cancel/restore section

Implement in `editOperations.js`:

```js
addSection()
cancelSection()
restoreSection()
```

Rules:

- cancelled sections stay in DB for audit/history
- `status = 'CANCELLED'`
- active grid filters hide them by default
- restore assigns the next available valid section sequence/ID unless the original ID is still free
- duplicate active section IDs are forbidden within one offering

---

# 11. Section ID operation

Implement `SET_SECTION_ID`:

```js
setSectionId(sectionId, newSectionId)
```

Validate:

- format
- uniqueness within the offering
- not conflicting with another active section

Do not allow a section ID to be assigned to another course/batch/semester namespace if that violates the existing naming convention. Keep validation scoped to the actual existing uniqueness rules.

---

# 12. Reletter operation

`reletterService.js`:

```js
async function reletterOffering({ offeringId, orderedSectionIds, transaction })
```

Default output:

```text
A B C D E ...
```

The service must call the canonical letter generator and never duplicate letter-generation logic in React.

---

# 13. Merge/unmerge

Use the existing merge model semantics where possible.

Implement:

```js
previewMergeSections()
applyMergeSections()
previewUnmergeSection()
applyUnmergeSection()
```

Merged section example:

```text
A + B + C -> ABC
```

The logical enrolled count/capacity must be explicit.

Do not accidentally create three independent sections that happen to share text `ABC`.

Use the existing `is_merged`, `merged_letters`, and `section_letters` fields consistently.

---

# 14. Remarks and attributes

Single-value operations:

```text
SET_REMARK
CLEAR_REMARK
SET_MAJOR_ATTRIBUTE
SET_MINOR_ATTRIBUTE
```

For bulk operations, values are explicit constants. Do not let the client send arbitrary SQL expressions.

---

# 15. Locked rows

Every mutation checks lock state server-side.

A locked row cannot be changed by a normal planner.

Admin/unlock permission can explicitly unlock it.

Do not rely on the disabled state of a React button for protection.

---

# 16. Change sets

## `changeSetService.js`

Implement:

```js
createChangeSet({ cycleId, actor, operationType, reason, preview })
finalizeChangeSet({ changeSetId, affectedCount, metadata, transaction })
getChangeSet(changeSetId)
```

A change set groups all row-level audit entries from one user action.

Example:

```text
change_set_id = 8d0c...
operation = SET_CAPACITY
matched = 12
reason = "Reduce morning sections to 35"
```

---

# 17. Audit detail

For each changed row, store enough information to explain the change later:

```json
{
  "before": { "capacity": 40 },
  "after": { "capacity": 35 },
  "selector": { "batch": ["UGLE2026"] },
  "operation": "SET_CAPACITY"
}
```

Do not store enormous full-row JSON if only two fields changed.

Keep audit entries bounded.

---

# 18. Optimistic concurrency

Single-row edits must pass:

```json
"expected_revision": 7
```

Update with:

```sql
WHERE id = :id AND revision = :expected_revision
```

If zero rows are affected, return:

```text
409 EDIT_CONFLICT
```

For large batch edits, the filter is resolved against current state at apply time. The UI must warn that a batch action uses the current matching set, not the preview snapshot.

---

# 19. Preview semantics

Preview must be human readable.

Example response:

```json
{
  "data": {
    "matched_count": 8,
    "sample": [
      {
        "section_id": "UGSEM3A",
        "course_code": "ACCT201",
        "capacity_before": 40,
        "capacity_after": 35
      }
    ],
    "warnings": []
  }
}
```

For resection preview, return the proposed section sizes:

```json
{
  "offering": "UGLE2026|Sem-3|ACCT201",
  "before": [40,40,40,40,40,40,30,30],
  "after": [35,35,35,35,35,35,35,35,20]
}
```

The UI should never have to calculate this.

---

# 20. Routes

Create:

```text
POST /api/planning/cycles/:id/edits/preview
POST /api/planning/cycles/:id/edits/apply
GET  /api/planning/cycles/:id/changes
GET  /api/planning/cycles/:id/changes/:changeSetId
```

Optional later:

```text
POST /api/planning/cycles/:id/changes/:changeSetId/revert
```

Do not implement automatic undo by reversing arbitrary SQL. A safe revert endpoint belongs to a later iteration unless the inverse operation is explicitly implemented and tested.

---

# 21. Existing controllers

Keep current:

```text
sectionController.js
```

for compatibility, but internally delegate simple PATCHes to the same editing service.

This is critical: there must not be one validation rule for:

```text
PATCH /sections/:id
```

and another for:

```text
POST /edits/apply
```

Both use `editOperations.js`.

---

# 22. Batch operation examples that must work

### Example A — capacity

```text
Filter: Batch=UGLE2026, Semester=Sem-3, Course=ACCT201
Operation: SET_CAPACITY 35
```

### Example B — department remark

```text
Filter: Department=Finance, Semester=Sem-3
Operation: SET_REMARK "Finance department finalised"
```

### Example C — add section

```text
Filter: Course=ACCT201
Operation: REBALANCE_SECTIONS
```

### Example D — lock all completed faculty assignments

```text
Filter: FacultyStatus=FULLY_ASSIGNED
Operation: LOCK_ROWS
```

---

# 23. Security requirements

Do not permit a user to edit outside their planning scope.

For HOD/Dean scope:

- selectors are intersected with server-side department/school scope
- client filters can narrow scope but never expand it

This must happen before mutation.

Do not trust `department_id` supplied by browser as an authorization boundary.

---

# 24. Tests

At minimum:

```text
SET_CAPACITY single row
SET_CAPACITY 500 rows
EDIT_CONFLICT revision mismatch
LOCKED edit rejected
RESECTION 300 students -> expected sizes
ADD section -> unique ID
CANCEL section -> remains auditable
RESTORE section -> valid sequence
MERGE A+B -> AB
UNMERGE AB -> A/B
SET_REMARK
CLEAR_REMARK
scope enforcement
zero-match preview
```

Every bulk test must assert transaction behavior: if row 17 fails validation, earlier rows must not remain changed unless the operation is explicitly designed as partial and documented. For Phase 5, bulk operations are **all-or-nothing**.

---

# 25. Verification

```bash
cd server
npm test -- editService
npm test -- resectionService
npm test -- audit
```

Manual:

```bash
curl -X POST http://localhost:5000/api/planning/cycles/123/edits/preview ...
curl -X POST http://localhost:5000/api/planning/cycles/123/edits/apply ...
```

Then verify:

```sql
SELECT revision FROM app.plan_section WHERE id = ...;
SELECT * FROM app.plan_audit_log WHERE change_set_id = '...';
```

---

# 26. Acceptance criteria

- [ ] Bulk editing is server-driven.
- [ ] Every bulk operation supports preview before apply.
- [ ] Filters are re-resolved server-side at apply time.
- [ ] No arbitrary frontend rules reach SQL.
- [ ] All-or-nothing transaction semantics exist.
- [ ] Revision conflicts are detected.
- [ ] Existing grid PATCHes share the same operation logic.
- [ ] Re-sectioning uses the canonical sectioning engine.
- [ ] Merge/unmerge and reletter operations remain supported.
- [ ] Every batch action is auditable as a change set.
