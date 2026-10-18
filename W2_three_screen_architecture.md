> Read `../00_README_START_HERE.md` first. Depends on W1.

# W2 — Three-screen architecture (routes, navigation, shared components)

## Navigation
- `constants/navigation.js`: replace the single *Academic Planning* link with a **group** (same shape as *Academic Audit*) and three children:
  ```js
  { type:'group', name:'Academic Planning', icon: AcademicCapIcon, children:[
    { name:'Prepare',  href:'/planning/prepare',  icon: ClipboardDocumentCheckIcon, roles:['admin'],                                   activePrefixes:['/planning/prepare'],  landingRoles:['admin'] },
    { name:'Allocate', href:'/planning/allocate', icon: UserGroupIcon,              roles:['admin'],                                   activePrefixes:['/planning/allocate'] },
    { name:'Build',    href:'/planning/build',    icon: TableCellsIcon,             roles:['admin','Faculty','user','AdminLite'],      activePrefixes:['/planning/build'],    landingRoles:['Faculty','user','AdminLite'] },
  ]}
  ```
  `pickLandingHref` (navUtils) already supports `landingRoles`; update `navUtils.test.js`. `ContextualNavBar` then shows the pills automatically.
- Optional: put a small status dot on each pill (✓ / ●) using `useSelectedCycle` + stage list; keep it out of `navigation.js` (render in `ContextualNavBar` only when the active group is planning).

## Routes (`App.jsx`)
```
/planning                       → <Navigate to="/planning/prepare" replace/>   (Faculty/user/AdminLite → /planning/build)
/planning/prepare               → <PlanningGroupScreen group="prepare"/>
/planning/prepare/:stage        → same (stage ∈ setup|crosslist)
/planning/allocate[/:stage]     → group="allocate" (allocation|review|electives|capacity)
/planning/build[/:stage]        → group="build"    (sectioning|faculty|final)
/planning/*                     → <Navigate to="/planning" replace/>
```
Cycle id stays in `?cycle=` (pills link without it; `useSelectedCycle` restores it from localStorage and re-adds it to the URL).

## Shared components (create in `components/planning/workflow/`)
| File | Responsibility |
|---|---|
| `groups.js` | `GROUPS = { prepare:{label,stages:['SETUP','CROSSLIST']}, allocate:{…4}, build:{…3} }`, `SLUG_TO_KEY`, `KEY_TO_SLUG`, `STAGE_NUMBER` (1–9), `stageCopy` (title, one-line purpose, how-it-works bullets) |
| `PlanningGroupScreen.jsx` | page for one group: runs W1 states, loads stages via `workflowStageService.list`, picks the active stage (route → first `IN_PROGRESS/REOPENED` in the group → first not completed → first), renders the zones below, **auto-starts** a not-started, unblocked stage when an admin opens it |
| `CycleBar.jsx` | title (group name), `CycleSwitcher`, **New cycle** (admin) |
| `ProgressStrip.jsx` | three chips *Prepare 2/2 · Allocate 1/4 · Build 0/3*; each chip clickable (goes to that screen's current stage); shows ⚠ if any stage in the group is stale |
| `StageTabs.jsx` | horizontal tabs for the group's stages: number, label, status icon; blocked tabs are clickable but open a blocked banner (never a dead click); scrollable on mobile |
| `StageHeader.jsx` (rework) | fixed slots: left = title + status chip, one-line purpose, "How this stage works"; right = **Export** then **primary action** (always in that order), overflow ⋯ (Reopen, Audit history, stage-specific rare actions) |
| `StageGateBanner.jsx` | Blocked ("Finish *Cross-listing* first" + button to go there) · Stale ("*Cross-listing* changed after this stage was completed" + **Review & re-complete**) · Completed ("Completed by X, date" + **Reopen**) |
| `StageFooter.jsx` | **Back: <previous stage>** / **Next: <next stage> →**; at the end of a group the button reads "Continue to Allocate →" and navigates to the next screen. Next is enabled only when the current stage is Completed |
| `StageState.jsx` | `StageEmpty`, `StageError`, `StageSkeleton` (from W1) |

**Delete** `StageRail.jsx` (vertical rail) and its tests once replaced; delete `PlanningWorkflow.jsx` (superseded by `PlanningGroupScreen`).

## Status model in the UI
`deriveStatus(stage)` → `done` (COMPLETED & not stale) · `stale` (COMPLETED & stale) · `current` (IN_PROGRESS/REOPENED) · `blocked` (`is_blocked`) · `todo`. One function, used by tabs, strip, header and pills so the icons never disagree.

## Role behaviour
- Admin: all three screens, all stages.
- HOD/Dean (non-admin with scope): only **Build**; StageTabs shows Faculty and Final (Sectioning hidden); department/school filtering comes from `usePlanningScope`.
**Tests (vitest):** `deriveStatus` table; default-stage selection per group; Next enabled only after completion; role tab filtering; Export is rendered before the primary button in `StageHeader`; pills render from navigation data.
**Done when:** the three pills work, each screen shows only its stages, and the header/footer slots are identical on all nine stages.
