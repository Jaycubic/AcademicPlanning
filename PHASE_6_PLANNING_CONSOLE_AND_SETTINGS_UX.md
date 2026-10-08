# PHASE 6 — Planning Console Redesign + Simple Pre-Generation Settings

**Owner:** Team B / Engineer B  
**Dependency:** Phases 4–5  
**Blocks:** Phase 7 frontend workspace integration  
**Primary goal:** remove pre-planning cognitive overload and give the planner one clear Generate action with only human-relevant settings.

> **Antigravity instruction:** This is a UX simplification phase. Do not put business rules back into React. The console should explain the system in plain language while the backend owns the complexity.

---

# 1. Files to modify

```text
Code/src/pages/planning/PlanningConsole.jsx
Code/src/components/planning/console/CreateCycleModal.jsx
Code/src/components/planning/console/PipelineTab.jsx
Code/src/components/planning/console/SettingsTab.jsx
Code/src/components/planning/console/CycleSwitcher.jsx
Code/src/components/planning/console/PlanningConsoleHeader.jsx
Code/src/components/planning/console/PipelineRunPanel.jsx
Code/src/hooks/planning/usePlanningJob.js
Code/src/services/planning/guideService.js
Code/src/services/planning/jobService.js
Code/src/constants/planningUi.js
```

## Create

```text
Code/src/components/planning/console/GeneratePlanPanel.jsx
Code/src/components/planning/console/GenerationResultBanner.jsx
Code/src/components/planning/console/GenerationProgressDialog.jsx
Code/src/hooks/planning/usePlanGeneration.js
Code/src/services/planning/generationService.js
Code/src/utils/planning/generationMessages.js
```

## Remove/retire

```text
Code/src/components/planning/console/PipelineRunPanel.jsx
Code/src/components/planning/console/* cards that expose individual DEMAND/COPY_FORWARD/SECTIONING actions
```

Keep files only when another non-generation workflow genuinely uses them.

---

# 2. Final console information architecture

The console should expose four concepts only:

```text
1. Cycle
2. Generate Plan
3. Settings
4. Current plan status/summary
```

Do not display:

```text
Preflight
Demand Run
Copy Forward Run
Sectioning Run
Pipeline Queue
Job ID
Redis
Rust
internal rule names
```

Those are implementation details.

---

# 3. PlanningConsole layout

Target structure:

```jsx
<PlanningConsole>
  <PlanningConsoleHeader />
  <GenerationResultBanner />
  <GeneratePlanPanel />
  <SimpleSummary />
  <SettingsTab />
</PlanningConsole>
```

The normal landing experience should make the Generate button visually primary.

---

# 4. `GeneratePlanPanel.jsx`

Implement:

```js
function GeneratePlanPanel({ cycle })
```

Behavior:

- if no cycle exists: show Create Cycle
- if cycle is DRAFT: show `Generate Plan`
- if generated and editable: show `Regenerate Plan` only to authorized roles
- if under review/locked: show status instead

Button labels:

```text
Generate Plan
Regenerate Plan
```

Do not use “Run Pipeline”.

---

# 5. Generation confirmation

For first generation:

No confirmation modal is required if the cycle is empty.

For regeneration:

Show confirmation:

```text
Regenerate this plan?

This will rebuild the generated course and section structure from the current rules.
Existing manual edits, section changes and faculty assignments will not be preserved.

[Cancel] [Regenerate]
```

This warning must be impossible to miss.

---

# 6. `usePlanGeneration.js`

Implement:

```js
function usePlanGeneration(cycleId)
```

Return:

```js
{
  generate,
  regenerate,
  isGenerating,
  stage,
  message,
  error,
  result,
  reset
}
```

`generate()` calls only:

```text
POST /api/planning/cycles/:id/generate
```

No polling.

No job ID.

No Socket.IO event for completion.

---

# 7. Loading UX

Because planning is synchronous, the browser should show a modal/drawer with stage messages.

Example:

```text
Building academic plan

✓ Reading course rules
✓ Reading course allocation
• Calculating sections
○ Validating plan
○ Saving plan

This may take a little while. You can keep this page open.
```

The backend response is final. The stage messages can be implemented as timed/local UI messages while the request is active if no streaming transport is adopted.

Do not pretend to know exact backend progress percentages unless the backend actually provides them.

Preferred message sequence:

```text
Preparing your plan…
Calculating course demand…
Building carry-forward courses…
Calculating sections…
Checking the plan…
Saving the completed plan…
```

---

# 8. Error UX

Map error codes to human messages:

```text
PLANNING_INPUT_MISSING
→ "The plan cannot be generated because required source data is missing."

PLANNING_INPUT_INCONSISTENT
→ "Some course data is inconsistent. Review the warnings below."

PLANNING_ENGINE_UNAVAILABLE
→ "The planning calculation service is temporarily unavailable. No data was changed."

EDIT_CONFLICT
→ not used here

CYCLE_LOCKED
→ "This planning cycle is locked and cannot be regenerated."
```

Show expandable technical details only to admins.

---

# 9. `GenerationResultBanner.jsx`

After success show:

```text
Plan generated successfully
1,799 sections · 1,160 offerings · 909 courses · 4,537 credits

Faculty has not been assigned yet.
```

Actions:

```text
Open Planning Grid
Open Faculty Assignment
View Summary
Export Excel
```

Do not make the user navigate through pipeline tabs to find the result.

---

# 10. Settings UX

Keep settings human-readable.

### Section size

```text
Default section capacity
[ 40 ]

Use this when a course has no specific capacity rule.
```

### Sectioning

```text
Sectioning strategy
(o) Fill sections, then rebalance the final section
( ) Divide students as evenly as possible
```

### Tail balance

```text
Minimum final-section size
[ 75% ] of the configured capacity
```

### Faculty workload

```text
Expected teaching credits per faculty
[ 12 ]
```

### Course allocation

Show simple statement:

```text
The system will use allocated Major/Minor course data for years 2–4
and previous-year structure for first year and other configured carry-forward programs.
```

Do not show the raw regex or cohort indexes.

---

# 11. Advanced settings

An accordion named:

```text
Advanced rules
```

may expose:

- demand programs
- demand cohort years
- copy-forward behavior
- attribute conflict strategy
- owner resolution priority

These must use friendly labels and dropdowns/multi-selects, not raw JSON.

Do not expose arbitrary expressions or JavaScript regexes to ordinary users.

---

# 12. API service

## `generationService.js`

Implement:

```js
async function generatePlan(cycleId, options = {})
async function getGenerationReadiness(cycleId)
```

Return parsed server envelopes.

Normalize error objects so React components do not need to know Axios internals.

---

# 13. Remove old job hook usage

`usePlanningJob.js` may remain for genuine async export/notification workflows, but it must no longer be used by the planning generation UI.

The following runtime usage must disappear from the console:

```text
jobService.get
job.status
job:progress
job:done
job:error
```

That directly removes the current “backend completed but UI says nothing” failure mode.

---

# 14. Planning Console tabs

The old tabs should be reduced to:

```text
Plan
Settings
Summary
```

The actual grid is linked as a primary destination rather than a configuration tab.

Do not show a dedicated “Pipeline” tab.

Faculty, Review and Reports can remain separate application pages because they serve different roles.

---

# 15. Cycle creation

Retain the existing `CreateCycleModal` but simplify visible inputs to:

```text
Academic Year
Annexure Academic Year
Previous Planning Cycle
Default Capacity
```

Advanced fields are collapsed.

After creation, stay on the console and show Generate Plan.

Do not start generation automatically unless the user explicitly clicked a single `Generate` action.

---

# 16. No Planning Home

The old Planning Home should not return.

If an existing `/planning/home` route/bookmark exists, redirect to:

```text
/planning/console
```

Do not show duplicate dashboards.

---

# 17. Role-aware buttons

Admin:

```text
Generate
Regenerate
Settings
```

HOD/Dean:

```text
Open plan
Faculty assignment
Review
```

They should not see generation controls unless role policy explicitly permits generation.

Backend authorization remains authoritative.

---

# 18. Summary strip

After generation, show compact metrics:

```text
Sections   1,799
Courses    909
Offerings  1,160
Credits    4,537
Faculty    0 assigned
```

Do not add charts to the generation screen. Detailed analysis belongs in Reports.

---

# 19. Testing

Add React tests:

```text
Generate button visible for DRAFT
Generate button disabled while request active
No polling starts
Success result displays returned summary
PLANNING_ENGINE_UNAVAILABLE produces human message
Regeneration warning appears
Locked cycle does not show regenerate
Settings save/load correctly
Old Pipeline cards not rendered
```

Do not write tests for implementation details such as exact internal hook timers unless needed.

---

# 20. Verification searches

```bash
grep -RniE "Run Pipeline|Run Demand|Run Copy Forward|Run Sectioning|PIPELINE_RUN|jobService\.get|usePlanningJob" Code/src/components/planning Code/src/pages/planning
```

No generation screen should depend on those strings/components.

Build:

```bash
cd Code
npm run lint
npm run build
npm test
```

---

# 21. Acceptance criteria

- [ ] Planner sees one Generate action.
- [ ] No queue/job ID appears.
- [ ] No sequence of manual pipeline steps is required.
- [ ] Settings are understandable without reading backend implementation.
- [ ] Regeneration warning is explicit.
- [ ] Generation errors are human-readable.
- [ ] Successful generation immediately exposes the plan/grid.
- [ ] No old Planning Home cognitive flow remains.
