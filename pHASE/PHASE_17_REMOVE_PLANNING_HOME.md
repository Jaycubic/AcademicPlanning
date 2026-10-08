# PHASE 17 — Remove "Planning Home"; the Planning Console is the starting point

**Decision (confirmed with target stakeholders):** Planning Home is unnecessary. The **Planning Console** already guides the work cleanly, so Home is deleted completely. This phase removes it **without losing the three things Home quietly did**: (1) being the *entry point* for every role, (2) being the *place the Course Allocation page sends you*, and (3) *explaining what a planning cycle is*.
**Supersedes:** Phase 11 §2 (Home nav item), §3 (Planning Home page, roadmap, wizard, run panel, explainer, role cards), §7 hook usage by Home. **Still valid from Phase 11:** next-step banner, help drawer, info tips, the hand-off from Course Allocation (retargeted to the Console).
**Owner:** Member C (frontend) + Member B (small backend cleanup, Task 7)  **Needs:** P12 merged  **Effort:** ~1 day

> **Antigravity prompt header:** *This is a removal + redirect phase. Delete exactly the files in Task 2, retarget the kept guide files as specified, and make no other behavioural change. After each Task run `npm run lint && npm run build`. Finish by running the grep gates in §9 and pasting the output in the PR.*

---

## 0. What the audit of the current code found (so nothing breaks)
- **Only these places reference Home:** `src/constants/navigation.js` (nav item, landing roles), `src/App.jsx` (lazy import, `/planning` → `/planning/home` redirect, the route), `PlanningHome.jsx` itself, `components/planning/guide/NextStepBanner.jsx` (it hides itself on Home and **falls back to `navigate('/planning/home')` for any "run this step" action**), `components/planning/guide/AllocationHandoff.jsx` (navigates to Home), and three `routeMatch: ['/planning/home']` entries in `utils/planning/helpContent.js`.
- **`AllocationHandoff` is not mounted anywhere** (the Course Allocation page never received it) — so today there is **no link from Course Allocation to Planning at all**. This phase wires it (to the Console).
- Home contained the **only** "run everything automatically" UI. The Console's Pipeline tab already offers the same five steps as separate cards, which the stakeholders prefer. So the one-click backend (`POST /cycles/start`, `POST /cycles/:id/pipeline/run`) becomes unused → removed in Task 7.
- The Console already supports `?tab=` and `?cycle=` deep links; it does **not** yet support `?new=1` (open "New Cycle") — added here.
- No frontend tests exist for the guide components, so there is nothing to migrate there.

## 1. What goes, what stays

| Remove | Keep (retargeted) |
|---|---|
| `PlanningHome` page, route and sidebar pill · roadmap · "Next step" card · cycle facts card · role cards · cycle explainer card · Start-planning wizard · "Run everything" panel | **NextStepBanner** (small bar on every planning page) · **HelpButton / HelpDrawer** (explains cycle, journey, roles) · **InfoTip** · **AllocationHandoff** (now → Console) · `useReadiness`, `useStartContext`, `guideService.startContext/readiness` |
| Backend `POST /cycles/start`, `POST /cycles/:id/pipeline/run`, `pipelineRunner`, `PIPELINE_RUN` worker | Backend `GET /start-context`, `GET /cycles/:id/readiness` |

> **One switch for stakeholders:** if they also dislike the banner, set `PLANNING_UI.showNextStepBanner = false` (Task 4.4). No code deletion needed.

---

## 2. Task 1 — Navigation & routes (`navigation.js`, `App.jsx`, new `PlanningEntry.jsx`)

### 2.1 `src/constants/navigation.js` — Academic Planning children (final)
Delete the `Planning Home` item. Move `landingRoles` as below. Remove the now-unused `MapIcon` import (lint).
```js
children: [
  { name: 'Course Allocation',  href: '/annexureStudent',    icon: CalendarIcon,               roles: ['admin','Faculty'] },
  { name: 'Planning Console',   href: '/planning/console',   icon: Cog8ToothIcon,              roles: ['admin'], landingRoles: ['admin'], activePrefixes: ['/planning/console'] },
  { name: 'Planning Grid',      href: '/planning/grid',      icon: TableCellsIcon,             roles: ['admin'], activePrefixes: ['/planning/grid'] },
  { name: 'Faculty Assignment', href: '/planning/workspace', icon: UserPlusIcon,               roles: ['admin','Faculty','user','AdminLite'], landingRoles: ['Faculty','user','AdminLite'], activePrefixes: ['/planning/workspace'] },
  { name: 'Dean Review',        href: '/planning/review',    icon: ClipboardDocumentCheckIcon, roles: ['admin','Faculty','user','AdminLite'], activePrefixes: ['/planning/review'] },
  { name: 'Reports & Export',   href: '/planning/reports',   icon: DocumentChartBarIcon,       roles: ['admin','Faculty','user','AdminLite'], activePrefixes: ['/planning/reports'] },
]
```
`navUtils.pickLandingHref` needs **no change** (it already prefers `landingRoles`). Result: clicking *Academic Planning* lands **admin → Planning Console**; **Faculty/user/AdminLite → Faculty Assignment**.

### 2.2 `src/pages/planning/PlanningEntry.jsx` (NEW, ~30 lines) — role-aware redirect
Purpose: bare `/planning` (and old bookmarks) go to the right screen. Uses `usePlanningScope()`; preserves the query string (`?cycle=`).
```
loading            → centered <Spinner/>
scope.is_admin     → <Navigate to={'/planning/console' + search} replace/>
any department with is_hod → <Navigate to={'/planning/workspace' + search} replace/>
else any school (Dean)     → <Navigate to={'/planning/review' + search} replace/>
else               → <EmptyState title="You are not set up for Academic Planning"
                      description="Ask an administrator to link your e-mail to your department (HOD) or school (Dean)."/>
```

### 2.3 `src/App.jsx` (inside the existing PLANNING ENGINE block)
- Remove `const PlanningHome = lazy(...)` and its `<Route path="/planning/home" element={<PlanningHome/>}/>`.
- Replace the `/planning` route and add a legacy redirect (old bookmarks / e-mails):
```jsx
<Route path="/planning"      element={<PlanningEntry />} />
<Route path="/planning/home" element={<Navigate to="/planning" replace />} />   {/* legacy bookmarks only */}
```
- Add `const PlanningEntry = lazy(() => import('./pages/planning/PlanningEntry'))`.

### 2.4 Dean-only users who click the sidebar pill
Their landing is *Faculty Assignment* (static by role). In `src/pages/planning/FacultyAssignment.jsx`, at the top of the component after the scope loads: if `!scope.is_admin && !scope.departments.some(d => d.is_hod) && scope.schools.length > 0` → `return <Navigate to={'/planning/review' + location.search} replace />`. (Users who are both HOD and Dean keep Faculty Assignment.) Field names are from the P5 `/me/scope` payload (`departments[].is_hod`, `schools[]`).

---

## 3. Task 2 — Delete (frontend)
```
src/pages/planning/PlanningHome.jsx
src/components/planning/guide/JourneyRoadmap.jsx
src/components/planning/guide/JourneyStep.jsx
src/components/planning/guide/NextStepCard.jsx
src/components/planning/guide/CycleExplainer.jsx
src/components/planning/guide/CycleFactsCard.jsx
src/components/planning/guide/RoleCards.jsx
src/components/planning/guide/StartPlanningWizard.jsx
src/components/planning/guide/PipelineRunPanel.jsx
src/components/planning/guide/StaleDataAlert.jsx        (delete unless a KEPT file imports it — the build tells you; if the banner uses it, keep it)
src/services/planning/__fixtures__/pipeline_result.json
```
Then clean what only those files used:
- `src/services/planning/guideService.js`: remove `startCycle` and `runPipeline`; keep `startContext`, `readiness`, and `emitPlanningChanged` **only if** a kept file imports it (otherwise remove).
- `src/utils/planning/journey.js`: remove the `JOURNEY_GROUPS` export (roadmap grouping). Keep `JOURNEY_STEPS` and `nextStepFor` (used by the banner).
- Run `npm run lint` — fix every "unused import" this creates; **do not** leave commented-out code.

---

## 4. Task 3 — Retarget the kept guide files

### 4.1 `components/planning/guide/NextStepBanner.jsx`
- Delete the `location.pathname === '/planning/home'` checks (≈ lines 34–35) — the banner now shows on every planning page.
- Replace the fallback `navigate('/planning/home')` (≈ line 63): for a CTA of type **ACTION** (Run preflight / demand / copy-forward / sectioning / Advance / Lock) navigate to **`/planning/console?tab=pipeline&cycle=${cycleId}`**; if already on the Console just set the `tab`/`cycle` search params. CTA of type **ROUTE** is unchanged.
- Admin-only ACTION CTAs are never shown to HOD/Dean (backend already omits them); keep that guard.

### 4.2 `utils/planning/helpContent.js`
- The three sections whose `routeMatch` is `['/planning/home']` (*What is a planning cycle?*, *The journey in 12 steps*, *Who does what*) → `routeMatch: ['/planning/console']`.
- Replace every mention of "Planning Home" in the text with "Planning Console". **Add** to the *What is a planning cycle?* section a final sentence: *"Start a new one with **New Cycle** in the Planning Console."* Keep the rest of P11 §6.2 wording (without the "Excel copy" paragraph, removed in P15).

### 4.3 `components/planning/guide/AllocationHandoff.jsx` (retarget)
- `variant='header'`: button label **"Continue to Academic Planning →"**, `navigate('/planning/console')`; render only when the user is **admin** (the Console is admin-only).
- `variant='banner'`: shown only to admin and only when `useStartContext().suggested` exists. Text (exact): *"Course allocation for **{year}** is ready — start academic planning for it."* Button **"Create planning cycle"** → `navigate('/planning/console?new=1')`. Remove any `?start=1` handling.

### 4.4 `src/constants/planningUi.js` (NEW, 5 lines) + `PageShell.jsx`
```js
export const PLANNING_UI = { showNextStepBanner: true, showHelpButton: true };
```
`PageShell.jsx`: render `<NextStepBanner/>` only if `PLANNING_UI.showNextStepBanner`, and `<HelpButton/>` only if `PLANNING_UI.showHelpButton`. Nothing else in PageShell changes.

---

## 5. Task 4 — Make the Console the starting point

### 5.1 `src/pages/planning/PlanningConsole.jsx` (≤ 15 added lines; coordinate with P13/P15 which also edit this file)
- **`?new=1`:** `useEffect` — if `searchParams.get('new') === '1'` and `!createModal.isOpen` → `createModal.onOpen()` **and** remove the param (`setSearchParams(p => { p.delete('new'); return p }, { replace: true })`) so refresh does not reopen it.
- **Empty state (no cycles), exact copy:** title **"No planning cycle yet"**; description **"A planning cycle is one complete academic-year plan — its settings, courses, sections, faculty and approvals. Create one to begin."**; primary button **"Create the first cycle"** (`createModal.onOpen`).
- Above the Pipeline cards (in `PipelineTab.jsx`, one `Text`): **"Run these steps in order. Each step unlocks the next."** (muted, 13 px).

### 5.2 `components/planning/console/CreateCycleModal.jsx` — pre-fill from the allocation data
Use `useStartContext()` (backend `GET /start-context` already exists). On open, **only for fields the user has not touched**:
- `academicYear` ← `suggested.academic_year`; `annexureAY` ← `suggested.annexure_academic_year`; `priorCycleId` ← `suggested.prior_cycle_id ?? ''` (helper text: `suggested.prior_reason`); `defaultCapacity` ← `suggested.default_capacity ?? 40`.
- Info strip above the form when a matching ledger year exists: *"Course allocation found for {year}: {students} students · {rows} records · {batches} batches."*
- If `blockers` contains `NO_LEDGER` or `LEDGER_NO_SOURCE_TYPE`: red `Alert` with the blocker message and a button to the blocker's `route` (Course Allocation); **disable** *Create* only for `NO_LEDGER`.
- On success: close, `setSearchParams({cycle: id, tab:'pipeline'})`, toast **"Cycle created. Next: run *Check data* in the Pipeline tab."**
- Keep the existing fields, validation and the `409 CYCLE_EXISTS` handling; remove the "(Baseline)" suffix if P15 has not already.

### 5.3 `components/planning/CycleSwitcher.jsx` — one-line explanation (replaces Home's explainer)
Caption **"Planning cycle"** with an `InfoTip` (ⓘ) whose text is: *"A planning cycle is one complete academic-year plan (for example AY 2027-28) with its own settings, courses, sections, faculty and approvals. This menu chooses which cycle you are viewing."* Menu items stay `AY 2027-28 · Sectioned`.

### 5.4 Wire the Course Allocation hand-off — `src/pages/AnnexureStudent.jsx` (only additions)
- Import `AllocationHandoff` from `../components/planning/guide/AllocationHandoff`.
- In **Zone 1**, next to the existing *Run Course Allocation* button: `<AllocationHandoff variant="header" />`.
- Directly under Zone 1: `<AllocationHandoff variant="banner" />`.
- In `handleCompleted` (≈ line 107): extend the existing success toast with a second sentence **"Next: create a planning cycle in Academic Planning."** and, if the toast helper supports it, an action button → `/planning/console?new=1`. **Do not change any allocation logic.**

---

## 6. Task 5 — Tests (add, small)
Vitest (installed in P7):
- `navUtils`: `pickLandingHref(group,'admin') → '/planning/console'`; `('Faculty') → '/planning/workspace'`.
- `PlanningEntry`: admin → `/planning/console?cycle=3` (query preserved); HOD-only → workspace; Dean-only → review; none → empty state.
- `NextStepBanner`: ACTION CTA navigates to `/planning/console?tab=pipeline&cycle=…`; ROUTE CTA navigates to its route; hidden when the flag is false.
- `CreateCycleModal`: prefills from a `start_context.json` fixture; `NO_LEDGER` disables *Create*; user-edited field is not overwritten.
- `AllocationHandoff`: header renders for admin only; banner hidden without `suggested`.

---

## 7. Task 6 — Backend cleanup (Member B; recommended, low risk, reversible via git)
Home was the only caller of the one-click pipeline. Remove it so no dead, admin-capable endpoints remain.
| File | Change |
|---|---|
| `server/routes/planningGuideRoutes.js` | Remove `POST /cycles/start` and `POST /cycles/:id/pipeline/run`. **Keep** `GET /start-context`, `GET /cycles/:id/readiness`. |
| `server/controllers/planning/guideController.js` | Remove `startCycle`, `runPipeline`. |
| `server/service/planning/guide/pipelineRunner.js`, `server/workers/planning/pipelineHandler.js`, `…/__tests__/pipelineRunner.test.js` | **Delete.** (`registry.js` auto-loads handlers; the boot log must now list the handlers **without** `PIPELINE_RUN`.) |
| `server/service/planning/guide/readinessRules.js` (≈ L83, `config.start`) | Replace the `config.start.copy_forward.source === 'NONE'` test. New `COPY_FORWARD` rule: `DONE` if `config.runs.copy_forward` exists; else `OPTIONAL` if there is **no** prior non-baseline cycle **and** no Foundation Core seed rows (nothing to copy from); else `READY`. Update its test table. |
| `PHASE_10` expectations | `config.start` and `config.runs.pipeline` are no longer written; ignore existing values. |
**Verify:** `GET /start-context` and `GET /cycles/:id/readiness` still return the P10 payloads; `smoke.js` (P12) still all ✓; `npm run test:planning:contract` shows no unmatched frontend call.

---

## 8. Coordination (merge order)
`PlanningConsole.jsx`, `CreateCycleModal.jsx` and `helpContent.js` are also edited by **P13** (Course Ownership tab) and **P15** (Import/baseline removal). Merge **P12 → P13/P15 → P17** (or rebase P17 last). P17's edits to those files are small and isolated: the `new` param effect, empty-state text, modal pre-fill, help text.

## 9. Verification gates (paste output in the PR)
```bash
# 1) No Planning Home left (only the legacy redirect line in App.jsx may match)
grep -rniE "planning/home|PlanningHome|JourneyRoadmap|NextStepCard|StartPlanningWizard|PipelineRunPanel|CycleExplainer|RoleCards|CycleFactsCard|\?start=1" Code/src
# 2) No wording left
grep -rni "Planning Home" Code/src          # must print nothing
# 3) One-click backend gone
grep -rniE "pipeline/run|cycles/start|pipelineRunner|PIPELINE_RUN|runPipeline|startCycle" server Code/src   # nothing
# 4) Build, lint, contract, smoke
npm run lint && npm run build && npm run test && npm run test:planning:contract
node server/scripts/planning/smoke.js --base http://localhost:5000 --user <admin> --pass <pw>
```

### Manual QA
1. Sidebar → *Academic Planning* as **admin** → lands on **Planning Console**; pills: Course Allocation · Planning Console · Planning Grid · Faculty Assignment · Dean Review · Reports & Export (no Planning Home).
2. As **HOD** → lands on Faculty Assignment; as **Dean-only** → redirected to Dean Review; as a user with no mapping → the empty-state message.
3. Open `/planning/home` (old bookmark) → redirected correctly; `/planning` → role redirect.
4. **Course Allocation** page shows **"Continue to Academic Planning →"** (admin) and, if a new allocation year has no cycle, the blue banner → **Create planning cycle** opens the Console with **New Cycle already open and pre-filled** (year, allocation year, prior cycle, capacity, allocation counts).
5. Create the cycle → lands on the Pipeline tab with the "Next: run *Check data*" toast; banner "Next step: …" appears; clicking its action goes to the Pipeline tab (not a 404, not Home).
6. With no cycles: Console shows the exact empty-state text and **Create the first cycle**.
7. Help button on the Console opens *What is a planning cycle?*; the cycle dropdown's ⓘ shows the one-line explanation.
8. Backend: `POST /api/planning/cycles/start` and `POST …/pipeline/run` now return 404; readiness and start-context still work.

## 10. Acceptance checklist
- [ ] All grep gates clean; `npm run build`, lint, tests, contract test and smoke test green.
- [ ] No route, menu item, text or help section mentions Planning Home.
- [ ] Every role has a sensible landing page; old `/planning/home` links still work (redirect).
- [ ] Course Allocation → Console hand-off exists and opens a **pre-filled** Create Cycle form.
- [ ] No capability the Console had before was removed (all five pipeline cards, tabs, lifecycle bar intact).
- [ ] Only the files named in this document changed (`git diff --stat` pasted).
