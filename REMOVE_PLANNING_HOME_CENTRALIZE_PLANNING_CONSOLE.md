# Post-Implementation Patch — Remove Planning Home and Make Planning Console the Single Entry Point

**Project:** AcademicPlanning  
**Document type:** Standalone corrective implementation brief  
**When to apply:** After the original nine phases have already been implemented  
**Scope:** Frontend route ownership, application navigation, Planning Home retirement, Planning Console entry flow, regression tests  
**Not a new numbered phase:** This patch supplements the completed nine-phase implementation. Do not restart, renumber, or reimplement those phases.

---

## 1. Why this patch exists

The completed nine-phase architecture already says that Planning Home should not return. In particular:

- `00_OVERVIEW.md` marks the previous Planning Home / Guided Flow and old Phase 17 as superseded.
- Phase 6 defines Planning Console as the simple pre-generation experience and says `/planning/home` should redirect to `/planning/console`.
- Phase 7 defines Planning Grid as the main post-generation editing workspace.
- Phase 8 retains Faculty Assignment and review workflows as separate post-generation workflows.
- Phase 9 includes a grep gate for old Planning Home references.

However, the Phase 6 file list did not explicitly assign all application-shell responsibilities: the actual route table, module index route, sidebar/navigation configuration, legacy page entry, and route-level tests. As a result, the Console UX can be implemented while Planning Home remains reachable through the surrounding application.

This document closes that gap **after the nine phases are already implemented**.

## 2. Non-negotiable outcome

**Planning Console becomes the only entry point for starting academic plan generation. Planning Home is retired, not renamed or hidden.**

The normal planner experience must be:

```text
Open Academic Planning
        ↓
Planning Console opens directly
        ↓
Select an existing cycle, or create one if none exists
        ↓
Click Generate Plan
        ↓
The existing backend performs the complete generation operation
        ↓
Open the generated Planning Grid
```

This should have the same low-friction feel as starting an Audit: one obvious action, with the processing details handled by the system. The user must not have to pass through a separate Planning Home, dashboard, welcome page, guided start page, or pipeline page first.

### What “single entry point” means

- `/planning/console` is the canonical route for plan generation and cycle selection.
- `/planning` should resolve to the Console, either as the module index route or a redirect.
- `/planning/home` must be a backward-compatibility redirect only. It must not render a Planning Home component.
- The application navigation must not expose both “Planning Home” and “Planning Console”.
- The Console has one visually dominant primary action: **Generate Plan** (or **Regenerate Plan** when regeneration is valid and authorized).
- The Console must not reintroduce a guided pipeline, a collection of generation-step cards, or a duplicate dashboard.
- On successful generation, take the user directly to the generated Planning Grid using the app’s existing route convention. The grid must provide a clear way back to the Console if a user needs to generate or manage another cycle.

Cycle selection/creation and existing settings are not to be deleted. Keep them concise and secondary to the single primary Generate action.

## 3. Scope boundaries — preserve the completed implementation

This patch is primarily route, navigation, and frontend UX cleanup. Do **not** rebuild or redesign the nine-phase architecture.

### Do not change

- The direct generation endpoint already implemented by Phase 1.
- The rulebook, demand, and copy-forward logic from Phase 2.
- The stateless Rust section engine from Phase 3.
- Transactional plan persistence and summary queries from Phase 4.
- Surgical editing APIs and audit/change-set behavior from Phase 5.
- The core `PlanningConsole` generation logic or its API contract, except where needed to remove the old entry flow.
- The `PlanningGrid` and its editing operations from Phase 7.
- Faculty assignment, feedback, HOD/Dean, review, or lock workflows from Phase 8.
- Reports, exports, timetable readiness, and parity tests from Phase 9.
- Authentication, authorization, or role policy. Reuse the existing guards.

Do not add new endpoints, queues, job polling, generation orchestration, machine learning, or LLM functionality as part of this patch.

### Retire only the obsolete layer

Remove the old Planning Home page from active application routing and navigation. Delete its component and associated files only if they become genuinely unused after route and import analysis. Do not delete shared components simply because Planning Home used them.

---

## 4. First task: map the actual current implementation

Before editing, inspect the actual frontend source tree. The nine-phase document paths below are candidate locations, not permission to assume the current app is wired exactly that way.

Search in `Code/src` for:

```bash
rg -n -i "Planning Home|PlanningHome|/planning/home|Planning Console|PlanningConsole" Code/src
rg -n "path=.*planning|/planning" Code/src
rg -n -i "Academic Planning|Planning Home|Planning Console" Code/src
```

If `rg` is unavailable, use `grep -RniE`.

Identify and record the real files for:

1. The root router / route table and the `/planning` route group.
2. The current Planning Home component and any wrapper/layout that renders it.
3. The `PlanningConsole` page.
4. The sidebar, navigation registry, application menu, or module cards that expose planning links.
5. Any home/dashboard cards that route into Planning Home.
6. Route guards, role-based navigation, breadcrumbs, and active-menu state.
7. Planning Grid route and the existing successful-generation navigation behavior.
8. Existing route/navigation tests and test commands.

Potential files named in the original architecture include `Code/src/pages/planning/PlanningConsole.jsx`, but **discover the current route and shell files rather than relying on assumed filenames**. Do not create a second route registry or a second copy of the Console.

Before deleting anything, check all imports and references to the Planning Home component. A shared card or layout can be reused elsewhere; remove only Planning Home-specific wiring and dead code.

---

## 5. Route changes

### 5.1 Make Planning Console the canonical module entry

Update the existing route table so the canonical planning landing route is:

```text
/planning/console
```

Ensure the module entry behaves as follows:

```text
/planning             → /planning/console
/planning/            → /planning/console
/planning/home        → /planning/console   (legacy bookmark redirect only)
/planning/console     → render PlanningConsole
```

Implementation requirements:

- Use the router already in the application; do not introduce another router.
- Use a replace-style redirect for obsolete URLs so Back does not repeatedly return to Planning Home.
- Preserve relevant query parameters and the hash when redirecting where feasible, especially a selected cycle such as `?cycleId=...`.
- Do not create a redirect loop between `/planning`, `/planning/home`, and `/planning/console`.
- Apply the same authentication and authorization boundaries the planning module already uses.
- Respect the app’s existing trailing-slash and nested-layout conventions.
- If the current route is not nested under `/planning`, adapt the intent to the actual route design while keeping Console the canonical entry point.

### 5.2 Remove the active Planning Home route

After the legacy redirect is in place:

- Remove the route that renders the Planning Home component.
- Do not leave the old component accessible by an alias or a hidden menu item.
- Do not use CSS to hide the old page as a substitute for removing its route.
- Do not redirect old URLs to a new “planning dashboard” or another start page. Redirect them directly to the Console.

### 5.3 Preserve separate post-generation workflows

Do not collapse the actual working destinations into the Console page. The following may remain distinct routes according to the existing implementation and permissions:

- Planning Grid
- Faculty Assignment
- HOD/Dean Review and locking
- Reports and exports

The distinction is:

- **Console:** select/create cycle and start generation.
- **Grid and other workspaces:** work with a generated plan.

No post-generation destination should link back to Planning Home. Any link intended to start a new generation should point to Planning Console.

---

## 6. Navigation and application-shell changes

Update the existing navigation source of truth—the sidebar/menu registry/module card configuration used by the application.

### Required changes

1. Remove the “Planning Home” navigation item.
2. Remove duplicate planning entries that open different start/dashboard pages.
3. Retain one canonical entry such as **Academic Planning** or **Planning Console**, with its destination set to `/planning/console`.
4. Ensure clicking the planning item from anywhere in the application opens the Console directly.
5. Make the selected/active navigation state work for the Console and its child routes using the app’s existing navigation pattern. Do not make the old Home item active for the Console.
6. Update breadcrumbs, page titles, module shortcuts, quick links, and dashboard tiles that explicitly refer to Planning Home.
7. Remove only obsolete Home-specific cards and explanatory copy. Do not remove unrelated application Home/Dashboard functionality outside the Academic Planning module.
8. Reuse existing role visibility and permission checks. Navigation visibility is not a replacement for server authorization.

### Avoid recreating the problem

Do not add any of these as substitutes for Planning Home:

- “Planning Overview” page that merely repeats the same cards.
- “Start Planning” wizard that asks users to step through backend stages.
- A dashboard containing Generate, Demand, Copy Forward, Sectioning, and Preflight cards.
- A second Console component for administrators or HODs.

If different roles have different permissions, keep a single Console entry point and render the existing role-appropriate actions within the same experience. Unauthorized users must not see or invoke Generate/Regenerate actions unless the current role policy permits them.

---

## 7. Simplify the Planning Console itself

The Phase 6 UX contract remains authoritative, but apply it to the current implementation rather than recreating the page.

### 7.1 Initial / no-cycle state

Show a concise screen with:

- A clear page heading such as `Academic Planning`.
- The existing cycle selector, if cycles exist.
- A concise `Create Cycle` action if no usable cycle exists or the user is authorized to create one.
- A single prominent primary action when a cycle is ready: **Generate Plan**.
- Existing settings reachable in a secondary, compact area.

Do not require the user to visit a readiness page first. The Console/backend should validate the inputs through the existing generation contract and return a useful error if required inputs are missing.

### 7.2 Existing draft cycle

- Display the selected academic year/cycle clearly.
- Show one primary `Generate Plan` button for an eligible draft cycle.
- Keep the in-flight loading state and error mapping already implemented.
- Do not expose separate user actions for demand building, copy-forward, sectioning, queue jobs, or other internal stages.

### 7.3 Existing generated cycle

- Show the current plan status and a compact summary only if these already exist and are useful.
- Provide a direct action to open the generated Planning Grid.
- Show `Regenerate Plan` only for authorized roles and valid cycle states.
- Keep the existing explicit regeneration warning; never silently discard manual edits or faculty assignment.
- Do not make a duplicate dashboard out of summary charts, workflow cards, and repeated shortcuts.

### 7.4 Generate action and success path

When a user clicks `Generate Plan`:

1. Disable the button while the existing request is active.
2. Call the already-implemented direct generation service once.
3. Use the existing human-readable loading and error UI.
4. On success, use the returned cycle/plan identifier to navigate to the generated Planning Grid through the existing route convention.
5. Ensure refresh/deep-link behavior works on the destination route.
6. Do not trigger generation automatically on page load, route navigation, or cycle selection.
7. Do not create a new backend job, poll endpoint, queue, or socket workflow.

If the current grid route requires a specific query/path parameter, use the existing contract. Do not guess or create a conflicting route. If automatic navigation would break a deliberate existing user workflow, keep the success state on the Console but make the Grid the single prominent next action; document the reason in code/tests. The default recommendation is direct navigation to the generated Grid to eliminate an unnecessary extra click.

### 7.5 Error and permission behavior

- Preserve the existing generation error messages and structured error handling.
- A locked/review cycle must not display an actionable regeneration button.
- A user without generation permission must not see an enabled Generate/Regenerate action.
- The backend remains the authoritative authorization layer.
- A failed generation must not redirect the user to an empty or nonexistent grid.

---

## 8. Remove Planning Home components safely

After routes and navigation are updated:

1. Remove Planning Home imports from the route table and application shell.
2. Remove Planning Home-only links, cards, data hooks, CSS, tests, and assets if they are now unused.
3. Delete the page component only after confirming it is not reused elsewhere.
4. Remove unused exports/imports that cause lint or build errors.
5. Update any route constants to avoid having active code continue to treat `/planning/home` as the destination.
6. Keep `/planning/home` only where deliberately required to implement the backward-compatible redirect and its test.
7. Search outside `Code/src` only if the repository contains route/navigation references in test fixtures or frontend config that affect runtime.

Do not bulk-delete files based solely on their name. Inspect import usage first.

---

## 9. Test requirements

Add or update tests using the existing router/test framework. Do not introduce a new testing framework for this patch.

### 9.1 Route tests

Verify:

- Visiting `/planning` renders or redirects to Planning Console.
- Visiting `/planning/` resolves to the same Console.
- Visiting `/planning/home` redirects to the Console and does not render Planning Home.
- The legacy redirect uses replacement navigation where supported.
- Relevant search parameters (especially the selected cycle ID) are preserved where feasible.
- `/planning/console` renders exactly one Console.
- There is no redirect loop.
- Existing Planning Grid, Faculty Assignment, Review, and Reports routes remain reachable according to current permissions.

### 9.2 Navigation tests

Verify:

- There is no visible `Planning Home` navigation item.
- There is one canonical Academic Planning / Planning Console entry.
- Clicking it opens `/planning/console`.
- The active navigation state is correct on Console and its child workflows.
- Role-based visibility remains correct.
- Unrelated app-level Home/Dashboard routes are unchanged.

### 9.3 Console/generation flow tests

Verify:

- One primary `Generate Plan` action is visible for an eligible draft cycle.
- A user cannot start two concurrent requests by double-clicking.
- No old pipeline-step cards or actions are rendered in the Console.
- No generation call occurs merely by opening the Console.
- Successful generation opens the generated Grid or presents the one documented fallback CTA.
- A failed generation stays on a valid Console/error state.
- Locked cycles and unauthorized users cannot regenerate.
- Existing regeneration confirmation behavior is retained.

### 9.4 Full regression

Run the frontend commands already used by the project, such as:

```bash
cd Code
npm run lint
npm run build
npm test
```

If the test script does not support a plain `npm test`, run the project’s current targeted route/navigation/PlanningConsole tests and record the actual commands in the implementation summary. Do not change package scripts simply to make this patch pass.

Run the existing Phase 9 backend/Rust checks only if frontend changes expose a regression or the project’s normal CI requires them. This patch should not modify backend or Rust files.

---

## 10. Repository-wide verification gates

Run the following after the implementation and review the matches manually. Adjust ignored/generated directories as appropriate for the repository.

### 10.1 Find remaining Planning Home references

```bash
rg -n -i "Planning Home|PlanningHome|/planning/home" Code/src
```

Expected result:

- No visible label or navigation entry for Planning Home.
- No active route rendering a Planning Home component.
- The only allowed runtime reference is the deliberate legacy redirect and its test.
- Any comments/docs mentioning the old page must clearly mark it as retired; remove stale product copy where practical.

### 10.2 Find competing planning entry points

```bash
rg -n -i "Planning Console|Academic Planning|Start Planning|Planning Overview|/planning" Code/src
```

Review results in route configuration, menus, module cards, breadcrumbs, shortcuts, and buttons. Confirm that every normal entry to plan generation goes to the Console, not a second start page.

### 10.3 Confirm generation remains direct and singular

```bash
rg -n "Run Pipeline|Run Demand|Run Copy Forward|Run Sectioning|PIPELINE_RUN|DEMAND_RUN|COPYFWD_RUN|SECTIONING_APPLY|jobService\.get|usePlanningJob" Code/src
```

Old code may still exist for unrelated/retired internal paths, but it must not be reachable from the active Console generation flow. Do not remove unrelated references without checking call sites.

### 10.4 Review accidental backend scope creep

```bash
git diff -- server rust-planning-service
```

Expected: no backend or Rust changes for this frontend-only cleanup, unless a separately justified existing bug blocks the route contract. Do not create new APIs for this patch.

---

## 11. Phase-by-phase compatibility review

This patch does not replace the nine phases. It closes the navigation gap while respecting each phase’s responsibilities.

| Existing document | Compatibility requirement for this patch |
|---|---|
| `00_OVERVIEW.md` | Preserve the two-part architecture: simple pre-generation Console, flexible post-generation workspace. Keep old Planning Home / guided flow retired. |
| Phase 1 — Direct Execution and Contract Reset | Continue using the existing direct `POST /api/planning/cycles/:id/generate` contract. Do not revive queue/job orchestration. |
| Phase 2 — Rulebook Generator and Copy Forward | No changes to cohort, rulebook, demand, or copy-forward behavior. These stay behind Generate Plan. |
| Phase 3 — Rust Stateless Section Engine | No changes to Rust. It remains an implementation detail behind the backend contract. |
| Phase 4 — Plan Persistence and Summary | Preserve transaction, persisted cycle state, and summary APIs. Use existing returned cycle/plan identifiers for navigation. |
| Phase 5 — Surgical Editing API and Audit | Keep editing endpoints and history unchanged. Do not force users through Console when they are already editing a Grid. |
| Phase 6 — Planning Console and Settings UX | Tighten its stated “No Planning Home” requirement by explicitly changing the actual root route, navigation registry, page component usage, and tests. Keep one primary Generate action. |
| Phase 7 — Planning Grid and Batch Editing UI | Grid remains the main post-generation editing workspace. Preserve deep links and editing state/route conventions. |
| Phase 8 — Faculty, Feedback, and Workflow | Faculty assignment, HOD/Dean Review, permissions, and locks remain separate post-generation workflows accessible through their current routes. |
| Phase 9 — Parity, Reports, Export, and Hardening | Strengthen the existing grep gate with route/navigation tests and end-to-end validation. Preserve reports, exports, and parity behavior. |

---

## 12. Acceptance checklist

Do not mark this patch complete until every applicable item passes.

### Entry point

- [ ] `/planning/console` is the canonical plan-generation route.
- [ ] `/planning` resolves directly to the Console.
- [ ] `/planning/home` no longer renders Planning Home and only redirects for compatibility.
- [ ] Application navigation has no Planning Home item.
- [ ] No duplicate planning start/dashboard page remains active.

### User experience

- [ ] The Console has one dominant Generate Plan action for an eligible draft cycle.
- [ ] Cycle selection/creation and existing settings still work.
- [ ] No internal demand/copy-forward/sectioning steps are exposed as user actions.
- [ ] Generation is never triggered automatically on page load.
- [ ] After success, the user can immediately see the generated plan in the Grid.
- [ ] The user can still reach faculty assignment, review, reports, and exports.

### Safety and compatibility

- [ ] Role/permission checks are preserved.
- [ ] Regeneration warnings and locked-cycle protections remain.
- [ ] Existing cycle query parameters/deep links are preserved where appropriate.
- [ ] Unrelated application Home/Dashboard behavior is unchanged.
- [ ] No backend, Rust, or ML redesign was smuggled into this patch.

### Quality

- [ ] Route tests pass.
- [ ] Navigation tests pass.
- [ ] Console/generation flow tests pass.
- [ ] Lint and frontend build pass.
- [ ] Phase 9 grep gates were reviewed, and remaining Planning Home references are intentional only.

---

## 13. Required implementation handoff summary

When finished, report:

1. Which actual route/router file was changed.
2. Which actual navigation/sidebar/menu file was changed.
3. Which Planning Home components/files were removed, and which shared files were retained.
4. The canonical Console and Grid URLs in the implemented app.
5. How `/planning/home` redirects, including whether cycle query parameters are preserved.
6. What happens after successful generation.
7. The exact tests, lint, and build commands executed and their results.
8. Any remaining Planning Home search matches and why each one is intentional.

**Definition of done:** A planner clicks Academic Planning and arrives at the Planning Console directly. They select/create the cycle and click Generate Plan. Planning Home is not part of the active experience, generation internals remain hidden, and the existing Grid/faculty/review/report workflows continue to work.
