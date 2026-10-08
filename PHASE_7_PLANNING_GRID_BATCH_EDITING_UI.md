# PHASE 7 — Planning Grid as the Main Human Editing Workspace

**Owner:** Team C / Engineer C  
**Dependency:** Phases 5–6  
**Blocks:** Phase 8 faculty UX and Phase 9 final product validation  
**Primary goal:** turn the existing Planning Grid into the high-flexibility, low-cognitive-load workspace the redesigned architecture requires.

> **Antigravity instruction:** Reuse the existing grid components wherever possible. The task is not to throw away the current grid. The task is to connect it to the new server-side editing API and make common planning changes exceptionally fast.

---

# 1. Existing files to reuse

The current code already has most of the required building blocks:

```text
Code/src/components/planning/grid/PlanningGrid.jsx
Code/src/components/planning/grid/GridToolbar.jsx
Code/src/components/planning/grid/BulkBar.jsx
Code/src/components/planning/grid/SectionsTable.jsx
Code/src/components/planning/grid/OfferingsTable.jsx
Code/src/components/planning/grid/SectionEditModal.jsx
Code/src/components/planning/grid/OfferingEditModal.jsx
Code/src/components/planning/grid/ResplitModal.jsx
Code/src/components/planning/grid/MergeModal.jsx
Code/src/components/planning/grid/AddSectionModal.jsx
Code/src/components/planning/grid/RowActionsMenu.jsx
Code/src/components/planning/grid/GridFilterDrawer.jsx
Code/src/components/planning/grid/HistoryDrawer.jsx
Code/src/hooks/planning/useSectionsQuery.js
Code/src/hooks/planning/useSectionEdit.js
Code/src/services/planning/gridService.js
```

Inspect these first. Do not build a parallel grid application.

---

# 2. Files to create

```text
Code/src/components/planning/grid/BulkEditPanel.jsx
Code/src/components/planning/grid/EditPreviewDialog.jsx
Code/src/components/planning/grid/RuleBuilder.jsx
Code/src/components/planning/grid/SelectionSummary.jsx
Code/src/components/planning/grid/InlineCellEditor.jsx
Code/src/hooks/planning/useBulkPlanningEdit.js
Code/src/hooks/planning/usePlanningSelection.js
Code/src/services/planning/editService.js
```

Tests:

```text
Code/src/components/planning/grid/__tests__/BulkEditPanel.test.jsx
Code/src/components/planning/grid/__tests__/EditPreviewDialog.test.jsx
Code/src/components/planning/grid/__tests__/RuleBuilder.test.jsx
Code/src/hooks/planning/__tests__/useBulkPlanningEdit.test.js
```

---

# 3. Files to modify

```text
Code/src/components/planning/grid/PlanningGrid.jsx
Code/src/components/planning/grid/GridToolbar.jsx
Code/src/components/planning/grid/BulkBar.jsx
Code/src/components/planning/grid/SectionsTable.jsx
Code/src/components/planning/grid/SectionEditModal.jsx
Code/src/components/planning/grid/ResplitModal.jsx
Code/src/components/planning/grid/MergeModal.jsx
Code/src/components/planning/grid/AddSectionModal.jsx
Code/src/components/planning/grid/HistoryDrawer.jsx
Code/src/services/planning/gridService.js
Code/src/hooks/planning/useSectionEdit.js
```

---

# 4. Core interaction model

The grid has three levels of editing:

### Level 1 — inline/single-row edit

Click a cell or row → edit immediately.

Use for:

```text
capacity
remark
section ID
major attribute
minor attribute
```

### Level 2 — selected-row batch edit

Select rows → toolbar appears:

```text
Capacity
Sectioning
Faculty
Remark
Lock
More
```

### Level 3 — rule-based edit

Click:

```text
Apply rule
```

Choose filters → preview → confirm.

This is where the system handles hundreds of rows without the user selecting them one-by-one.

---

# 5. Grid landing state

Default view must be the section-level plan because that is what planners actually edit.

Columns should prioritize:

```text
Batch
Semester
Course Code
Course Title
Section
Capacity
Major
Minor
Department
Primary Faculty
Secondary Faculty
Remark
Status
```

Avoid showing every internal field by default.

Use a column chooser for advanced fields.

---

# 6. Selection model

## `usePlanningSelection.js`

Implement:

```js
selectRow(id)
selectRows(ids)
toggleAllVisible()
clearSelection()
selectedIds
selectedCount
```

Do not put all section objects into selection state. Store IDs only.

Selection should survive sorting/filtering when the row still exists in the current result set.

---

# 7. Bulk toolbar

`BulkBar.jsx` should appear only when `selectedCount > 0`.

Buttons:

```text
Edit
Re-section
Assign Faculty
Remark
More
```

The first action opens `BulkEditPanel` rather than 5 separate modals.

---

# 8. Bulk Edit Panel

## `BulkEditPanel.jsx`

Input sections:

```text
What do you want to change?

( ) Capacity
( ) Remark
( ) Major
( ) Minor
( ) Lock / Unlock
( ) Section ID
```

Then operation-specific input.

Example:

```text
Capacity
New capacity: [ 35 ]

[Preview 12 changes]
```

Do not directly execute when the operation affects multiple rows.

---

# 9. Edit preview dialog

## `EditPreviewDialog.jsx`

Show:

```text
12 sections will be changed

UGLE2026 · Sem-3 · ACCT201 · A   40 → 35
UGLE2026 · Sem-3 · ACCT201 · B   40 → 35
...

Warnings
• 2 sections have faculty assignments.

[Cancel] [Apply 12 changes]
```

For large selections:

```text
486 rows matched
Showing first 20
```

Do not render hundreds of rows.

---

# 10. Rule Builder

The “Apply rule” UI is intentionally simple.

Step 1:

```text
Apply to
[Sections ▼]
```

Step 2:

```text
Where
Batch      [UGLE2026      ▼]
Semester   [Sem-3        ▼]
Course     [ACCT201      ▼]
Department [Any          ▼]
```

Step 3:

```text
Action
[Set Capacity ▼]
Value [35]
```

Step 4:

```text
[Preview changes]
```

Do not expose SQL, regex, JSON, or rule IDs.

---

# 11. Search

Search must support:

```text
course code
course title
batch
section ID
faculty name
remark
```

Debounce requests but do not create a second client-side filtering engine for 1,800 rows unless the current grid architecture already uses virtualization.

Server-side filtering should be the source for the main list.

---

# 12. Quick filters

Keep the existing quick filters, but rename them into planner language:

```text
Needs attention
No faculty
Owner missing
Capacity issue
Missing section ID
Locked
Merged
Has remark
```

`Needs attention` should combine server-returned warning flags rather than duplicate complex rules in React.

---

# 13. Inline cell editing

## `InlineCellEditor.jsx`

Use for:

```text
capacity
remark
section ID
major
minor
```

On save:

```text
PATCH/POST single-row mutation
```

Pass:

```text
section_id
field
value
expected_revision
```

If `409 EDIT_CONFLICT`:

```text
“This row changed elsewhere. Reload it before editing again.”
```

Do not automatically overwrite the newer value.

---

# 14. Re-section UX

Reuse `ResplitModal.jsx`, but replace any internal calculation with the Phase 5 preview endpoint.

UI:

```text
Current
40 · 40 · 40 · 40 · 40 · 40 · 30 · 30

New capacity
[35]

Preview
35 · 35 · 35 · 35 · 35 · 35 · 35 · 35 · 20
```

The backend is responsible for the exact result.

If faculty assignments will be affected, show a mandatory warning.

---

# 15. Add Section

`AddSectionModal.jsx` should request only:

```text
Course/Offering
Requested capacity
```

The backend chooses the next legal section sequence/ID.

Do not ask the user to type `A`, `B`, `C` manually unless they are explicitly overriding a generated ID in advanced mode.

---

# 16. Merge UX

`MergeModal.jsx` should show:

```text
Selected sections
A  30
B  30
C  30

Combined enrolled: 90
Combined capacity: 120

Result
ABC
```

The backend validates whether the merge is legal.

---

# 17. History drawer

`HistoryDrawer.jsx` should consume:

```text
GET /cycles/:id/changes
```

Show:

```text
Today · Jofrey
Set Capacity
12 rows
Reason: Reduce morning sections

Today · HOD
Assign Primary Faculty
8 rows
```

Click a change set → details.

Do not show raw JSON by default.

Admin may expand technical metadata.

---

# 18. Grid data refresh strategy

After a bulk mutation:

1. close preview
2. show success toast
3. invalidate the relevant query
4. preserve current filters and sort
5. restore selection to empty

Do not redirect the user away from the current planning location.

---

# 19. Optimistic updates

Do not use optimistic updates for:

```text
resection
merge
bulk edits
faculty assignment
section ID changes
```

These are structural.

Simple remark edits may use optimistic UI if the current code already supports it, but server response must still reconcile the row revision.

---

# 20. Grid summary strip

Above the table show:

```text
1,799 sections
909 courses
1,160 offerings

Selected: 12
```

When filtered:

```text
486 sections match your filters
```

These numbers come from server metadata, not client counting.

---

# 21. Empty states

No plan:

```text
No plan has been generated yet.
Generate the academic plan from the Planning Console to begin.
```

No matches:

```text
No sections match these filters.
Clear one or more filters to broaden the result.
```

No faculty:

```text
No faculty assigned yet.
```

Do not present No Faculty as an error.

---

# 22. API service

## `editService.js`

Implement:

```js
async function previewEdit(cycleId, payload)
async function applyEdit(cycleId, payload)
async function getChangeSets(cycleId, params)
async function getChangeSet(cycleId, changeSetId)
```

All responses should be parsed into plain objects.

Do not expose Axios response objects to components.

---

# 23. Existing gridService changes

Keep existing functions for backwards compatibility, but add:

```js
previewEdit
applyEdit
getChangeSets
getChangeSet
```

Refactor `resplit`, `merge`, `unmerge`, `bulkUpdate` to use these operations where feasible.

The long-term target is one editing backend, not multiple partially overlapping APIs.

---

# 24. Accessibility requirements

Keyboard operations:

```text
Space = select row
Enter = edit focused field
Escape = cancel editor
Ctrl/Cmd+A = select visible rows only when grid is focused
```

Buttons need accessible labels.

Do not rely on cell background color alone to show edited/locked status.

---

# 25. Faculty integration placeholder

Bulk toolbar should include an `Assign Faculty` action even before Phase 8 is merged.

It can open the existing `BulkAssignModal` for now.

Do not create a second faculty picker.

---

# 26. Tests

Required:

```text
single-row inline edit
selection persists through sort
bulk preview renders affected count
bulk apply invalidates grid
zero-match rule
409 edit conflict
resection preview
merge preview
history drawer loads change sets
filters preserved after mutation
```

---

# 27. Verification

```bash
cd Code
npm run lint
npm run build
npm test -- PlanningGrid
npm test -- BulkEditPanel
npm test -- EditPreviewDialog
```

Manual scenarios:

1. Generate plan.
2. Search ACCT201.
3. Select all ACCT201 sections.
4. Change capacity to 35 using preview.
5. Apply.
6. Re-section.
7. Open history.
8. Refresh.
9. Confirm changes remain.

---

# 28. Acceptance criteria

- [ ] Grid is the main post-generation planning workspace.
- [ ] Single-row editing is fast.
- [ ] Batch edits use preview/confirm.
- [ ] Rule-based edits do not expose backend complexity.
- [ ] Re-sectioning is visual and server-computed.
- [ ] Merge/unmerge remains available.
- [ ] Audit history is visible.
- [ ] Current filters stay in place after edits.
- [ ] No large client-side rule engine is introduced.
