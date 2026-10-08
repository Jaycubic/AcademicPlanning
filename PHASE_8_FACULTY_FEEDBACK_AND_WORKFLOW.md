# PHASE 8 — Faculty Assignment, Feedback-Aware Picker, HOD/Dean Workflow

**Owner:** Team C / Engineer C  
**Dependency:** Phases 5–7  
**Blocks:** Phase 9 final workflow/report hardening  
**Primary goal:** make faculty assignment a smooth post-generation human task, using existing Faculty/Feedback components and showing feedback directly where the HOD/Dean makes the choice.

> **Antigravity instruction:** Do not change generation to assign faculty. Faculty belongs entirely to this phase after the plan exists.

---

# 1. Existing assets to reuse

Backend:

```text
server/controllers/planning/facultyController.js
server/service/planning/facultySearch.js
server/models/Faculty.js
server/models/Hod.js
server/models/Department.js
server/models/School.js
server/models/Area.js
server/models/EndTermSemFacultyFeedback.js
server/models/planning/PlanFeedbackIndex.js
```

Frontend:

```text
Code/src/components/planning/faculty/FacultyPicker.jsx
Code/src/components/planning/faculty/FacultyPickerDetail.jsx
Code/src/components/planning/faculty/FeedbackPanel.jsx
Code/src/components/planning/faculty/FeedbackDrawer.jsx
Code/src/components/planning/faculty/BulkAssignModal.jsx
Code/src/hooks/planning/useFacultySearch.js
Code/src/hooks/planning/useFeedbackMap.js
Code/src/services/planning/facultyService.js
Code/src/pages/planning/FacultyAssignment.jsx
Code/src/pages/planning/DeanReview.jsx
```

Do not build a second feedback lookup system.

---

# 2. Faculty assignment principle

When a course/section is created:

```text
Primary Faculty = blank
Secondary Faculty = blank
```

When a HOD or Dean edits the plan:

```text
pick faculty
see feedback
see current workload
set Regular/Visiting
set teaching credits
save
```

---

# 3. Faculty picker contract

The existing faculty search should return, where available:

```text
faculty ID
name
designation
department
school
area
employment type
active status
feedback score
feedback count
planned load
```

Do not call feedback API separately for each search result.

The backend `faculty/search` should aggregate feedback/plan load into the response already used by the picker.

---

# 4. Feedback display

In `FacultyPickerDetail.jsx`, show:

```text
Faculty Name
Designation
Department

Feedback
4.4 / 5.0
Based on 126 responses

Current planned load
8 / 12 credits
```

If no feedback:

```text
No recent feedback available.
```

Do not show `0.0` as if it were a real score.

---

# 5. Feedback semantics

Use the existing `feedback_scale_max`/feedback config.

Normalize feedback into:

```js
{
  score: number | null,
  maxScore: number,
  responseCount: number,
  available: boolean,
  term: string | null
}
```

The picker must distinguish:

```text
No data
```

from:

```text
Actual score = 0
```

---

# 6. Primary/secondary assignment

A section can have:

```text
PRIMARY
SECONDARY
```

Only one active faculty row per role unless the existing schema explicitly supports multiple. If multiple are supported, the UI must still make the role structure obvious.

---

# 7. Faculty type

Support:

```text
Regular
Visiting
```

Use the existing `regular_visiting` canonical values in the Faculty table.

Do not invent a new enumeration in React.

---

# 8. Teaching credits

When assigning faculty, default teaching credits from the offering/section convention, but allow authorized users to override.

The system must show the resulting load in the picker before confirmation.

Example:

```text
Assign 4 credits to Dr. X

Current load: 8 / 12
New load:     12 / 12
```

If the load exceeds expected capacity:

```text
12 / 12 → 16 / 12
Warning: workload exceeded
```

Do not necessarily block unless policy says so; the user asked for flexibility, not rigid prevention.

---

# 9. Bulk faculty assignment

Extend `BulkAssignModal.jsx` to use Phase 5 edit operations.

Flow:

```text
Select 12 sections
→ Assign Faculty
→ Search faculty
→ select faculty
→ choose Primary/Secondary
→ see impact
→ Apply
```

Backend receives a filter/selection and assignment intent.

Do not send 12 full section objects back to server as authoritative data.

---

# 10. Faculty edit operation types

Extend `editOperations.js` with:

```text
SET_PRIMARY_FACULTY
CLEAR_PRIMARY_FACULTY
SET_SECONDARY_FACULTY
CLEAR_SECONDARY_FACULTY
SET_FACULTY_TYPE
SET_FACULTY_CREDITS
```

Operations must:

- validate role permissions
- validate faculty exists/active where required
- update plan section faculty
- increment relevant section revision
- create audit detail
- preserve previous assignment in audit

---

# 11. Faculty replacement safety

When replacing a faculty member:

Preview:

```text
Current Primary Faculty
Dr. A

New Primary Faculty
Dr. B

Affected sections: 8

[Cancel] [Replace]
```

For a bulk operation, show first 10 affected rows and total count.

---

# 12. HOD workspace

`FacultyAssignment.jsx` should default to:

```text
My department
Unassigned first

[No faculty] [Primary assigned] [Secondary assigned] [Overload]
```

HOD does not need to understand cycle-generation internals.

---

# 13. Dean workspace

`DeanReview.jsx` should allow:

```text
School summary
Department progress
Unassigned faculty count
Overload count
Feedback availability
Review remarks
```

The Dean should be able to drill into any department and assign/replace faculty if policy permits.

---

# 14. Workflow simplification

Existing workflow statuses may remain in DB, but the UI should tell a simple story:

```text
Plan generated
    ↓
Departments assign faculty
    ↓
Dean reviews
    ↓
Plan locked
```

Do not force the user through an artificial series of pipeline stages.

---

# 15. Submission validation

Before HOD/Dean submission, backend should validate:

```text
unassigned Primary Faculty
invalid faculty IDs
missing required teaching credits
optional overloaded faculty warnings
missing course ownership
```

The response should group issues:

```json
{
  "blocking": [...],
  "warnings": [...]
}
```

Do not make every warning a blocking error.

---

# 16. Faculty load report

The existing `facultyLoadReport.js` should remain the source for detailed faculty load.

Ensure it reflects the newly editable plan rows.

Columns:

```text
Faculty
Department
Regular/Visiting
Assigned Sections
Assigned Credits
Expected Credits
Variance
Feedback Score
```

---

# 17. Faculty assignment history

History drawer should display:

```text
Primary Faculty changed
Dr. A → Dr. B
8 sections
By: HOD
Reason: Faculty reassignment
```

Store only the meaningful before/after values.

---

# 18. Permissions

Server-side permission checks:

### HOD

Can edit courses/sections/faculty within authorized department scope.

### Dean

Can edit/review within authorized school scope.

### Admin

Can edit globally unless locked policy prohibits.

The client should hide actions outside role, but backend must reject unauthorized requests.

---

# 19. Feedback loading performance

Do not fetch feedback once per section.

The faculty picker/search endpoint should return feedback summary for candidate faculty in one response.

Where a feedback index exists, use it.

---

# 20. Faculty assignment tests

Backend:

```text
assign primary
assign secondary
clear primary
replace primary
bulk assign 10 rows
inactive faculty rejected
scope violation rejected
feedback summary attached
load calculation updated
```

Frontend:

```text
picker shows feedback
no feedback state
bulk assignment preview
assignment success refreshes grid
conflict handling
```

---

# 21. Manual QA scenario

1. Generate plan.
2. Open Faculty Assignment.
3. Filter `No faculty`.
4. Select 8 ACCT201 sections.
5. Open Assign Faculty.
6. Search a faculty member.
7. Inspect feedback and load.
8. Assign Primary.
9. Refresh grid.
10. Confirm assignment persists.
11. Replace faculty with another person.
12. Confirm audit history.
13. Submit department.
14. Open Dean Review.
15. Confirm department progress.

---

# 22. Acceptance criteria

- [ ] Faculty assignment is entirely post-generation.
- [ ] Feedback is visible at the selection point.
- [ ] Primary/Secondary roles work.
- [ ] Regular/Visiting works.
- [ ] Bulk faculty assignment works.
- [ ] Load impact is visible.
- [ ] HOD/Dean see scoped data.
- [ ] Assignments are auditable.
- [ ] Workflow remains simple and human-oriented.
