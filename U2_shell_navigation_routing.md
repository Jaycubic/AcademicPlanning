> Read `../00_README_START_HERE.md` first. Depends on U1.

# U2 — Cockpit shell, navigation, routing, role landing
**Goal:** one sidebar entry, one URL scheme, one layout. Old URLs redirect.

**Create**
- `pages/planning/PlanningCockpit.jsx` — replaces `PlanningWorkflow.jsx`. Reads `:cycleId` and `:stage` from the route (not query params). Resolves default cycle (selected → open v2 cycle → most recent) and default stage (first `IN_PROGRESS`/`REOPENED`, else first unblocked `NOT_STARTED`, else last). Navigates with `navigate('/planning/<id>/<slug>')`. Stage slug map in `workflow/stageRoutes.js` (`setup, crosslist, allocation, review→COURSE_REVIEW, electives, capacity, sectioning, faculty, final`).
- `components/planning/workflow/CycleBar.jsx` — the only top bar: `CycleSwitcher`, **New cycle** (admin), gear menu (links to *Academic References* data pages: Annexure, Major & Minor, Negative Prerequisites, Student Master — this replaces the old Console's scattered links), help popover.
- `components/planning/workflow/NewCycleDialog.jsx` — replaces `console/CreateCycleModal` and the guide wizard. Fields: name, academic year (auto "AY YYYY-YY"), Annexure academic year (default same), prior cycle (auto-suggested latest cycle with offerings), copy defaults from prior cycle (checkbox). Calls `POST /api/planning/cycles` (backend creates the 9 stage rows; `workflow_version` no longer sent). On success navigate to `/planning/<id>/setup`.
- `components/planning/workflow/stageRoutes.js`, `components/planning/workflow/RoleLanding.jsx` (role logic below).

**Rework**
- `StageRail.jsx`: group headers **Prepare / Allocate / Build**; each item = status icon (✓ done, ● current, ○ not started, 🔒 blocked, ⚠ stale), label, and a one-line subtitle only on the active item. Sticky on desktop; becomes a horizontal scroll stepper under 900px. Items link with `<NavLink>`.
- `StageHeader.jsx`: title, **one-line purpose** (`stageCopy.js`: e.g. Allocation → "Core courses are allocated to students; electives are only tagged."), collapsible "How this stage works" (3–5 bullets, replaces Help drawer), primary action slot (right), **Export** button (always present, same position), overflow menu ⋯ (Reopen, Audit history). Remove `StageHeader`'s duplicate cycle info.
- `StageGateBanner.jsx`: three variants only — *Blocked* ("Complete Cross-listing first" + link), *Stale* ("Cross-listing changed after this stage was completed" + **Review & re-complete**), *Completed* ("Completed by X on date" + **Reopen**).
- `PageShell.jsx`: remove `CycleSwitcher` and `HelpButton`; keep engine-health banner and locked-cycle banner. Other pages may still use it until U6.
- Add `components/planning/workflow/uiStandards.md` (below) and `StageEmpty.jsx`, `StageError.jsx`, `StageSkeleton.jsx` shared states.

**Edit**
- `constants/navigation.js`: replace the *Academic Planning* group's 7 children with a single link `{ name: 'Academic Planning', href: '/planning', icon: AcademicCapIcon, roles: ['admin','Faculty','user','AdminLite'], activePrefixes: ['/planning'] }`; **remove** the group wrapper if the sidebar renders single items fine (check `navUtils.js`; update `constants/__tests__/navUtils.test.js`).
- `App.jsx`: routes
  ```
  /planning                    → PlanningCockpit (index)
  /planning/:cycleId           → PlanningCockpit
  /planning/:cycleId/:stage    → PlanningCockpit
  ```
  plus temporary redirects (`<Navigate replace>`): `/planning/workflow`, `/planning/console`, `/planning/grid`, `/planning/workspace`, `/planning/review`, `/planning/reports`, `/planning/home`, `/annexureStudent` → `/planning` (preserve `?cycle=` as `/planning/:cycle`). Remove lazy imports of `PlanningConsole`, `PlanningEntryRedirect` here (files deleted in U6). Keep lazy imports of Grid/Faculty/Review/Reports **pages** until U5 moves them.
- Global: remove mounting of `NextStepBanner` wherever it is mounted (grep from U1 step 4).

**Role landing (`RoleLanding.jsx`, `usePlanningScope`)**
- Admin → full rail.
- Department scope (HOD): rail shows only **Faculty** and **Final → Review**; default stage Faculty; department locked to scope.
- School scope (Dean): rail shows **Final** (Review & Approve, Reports); default Final.
- Anyone else with no scope → existing `PlanningGuard` empty state.

**UI standards (write to `uiStandards.md`, enforce in review)**
1. Layout: `StageHeader` → optional banner → body. Body max width 1400px; tables full width.
2. One primary button per stage (blue, top-right). Destructive/rare actions live in ⋯ with a `ReasonDialog` when they change data.
3. Status colours (`StatusChip`): green = done/allocated, blue = in progress/selected, amber = needs attention/stale/conflict, red = blocked/error/dropped, gray = frozen/not started, purple = forced.
4. Tables: sticky header, column picker, text search + filter drawer, row selection → bulk bar, server pagination, row count shown as "1–50 of 1,234", Export respects current filters.
5. Core rows show a lock icon; disabled actions have an explanatory tooltip ("Core courses cannot be dropped").
6. Numbers: thousands separators; deltas coloured; never raw `null`.
7. Copy: sentence case, verbs on buttons ("Run allocation", "Agree & continue"), no jargon like "ledger".
8. Every async view has loading skeleton, empty state with next action, and error state with retry.
9. Accessibility: focus-visible rings, aria-labels on icon buttons, keyboard-reachable rail.
**Tests (vitest):** route→stage mapping; default-stage selection; redirects; rail renders groups/statuses; role rail filtering; nav shows one planning link.
**Done when:** `/planning` loads the cockpit; every old URL lands there; sidebar has one planning item; `npm run build` green.
