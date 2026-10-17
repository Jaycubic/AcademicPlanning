# Academic Planning — UI/UX Redesign & Legacy Removal (START HERE)

**Why this exists.** Phases 1–12 added a workflow engine, but the UI still shows two products side by side: the old *Planning Console / Course Allocation / Planning Grid / Faculty Assignment / Dean Review / Reports* pages and the new *Planning Workflow (v2)* stepper (see the nav bar in your screenshot). Users must guess where to go, and the old screens still carry the old pipeline (Preflight, Demand, Copy-forward, Generate, Validate) and the old stats cards. This package replaces that with **one workflow cockpit** and **removes everything else**, from React pages to backend v1 branches to database tables.

**Decision recorded:** v1 is retired. All cycles become workflow cycles. Cycle 6 (AY 2026-27, FACULTY_ENTRY) is *migrated*, not deleted, so its faculty-entry work survives (U8).

## IDE rules (same environment as before)
1. You have **no DB/backend access**. Write code, run `node --check`, vitest, `node --test`; hand SQL to the user (U8). Preserve CRLF.
2. **Delete only after proof.** Before deleting any file, run `grep -rn "<basename without extension>" Code/src server --include=*.js --include=*.jsx` and confirm zero remaining imports/uses outside the deletion set. If a use remains, move the code (U1 shows the known ones) instead of deleting.
3. Never delete a backend route that a surviving frontend service calls. Use `npm run test:planning:contract` after every deletion; add `server/scripts/planning/listUnusedRoutes.js` (U7) to find dead routes.
4. One phase = one commit. The app must build (`npm run build`) and the planning tests must pass after each phase.
5. UI standards (U2 defines them) are mandatory for every stage screen.

## UX principles
1. **One place.** Everything about planning lives under a single sidebar item, *Academic Planning*. No second nav bar of pills.
2. **One path.** A left rail shows the stages in order, grouped *Prepare → Allocate → Build*. Each stage says what it is for in one line, has **one primary action**, and shows whether it is blocked, stale or done.
3. **Stats only where they guide a decision.** None on Allocation (plain grid). Cards on Course Review, Electives, Capacity, Sectioning. Setup shows a readiness checklist, not cards.
4. **Flexible, never silent.** Any completed stage can be reopened with a reason; downstream stages show "stale". Core rows are locked (lock icon, tooltip) everywhere.
5. **Everything exports** from the stage header (**Export** button, same place on every stage).
6. **Role-aware.** Admins see all nine stages. HODs/Deans see only their work (*Faculty entry*, *Review*), filtered to their department/school.
7. **No dead ends.** Every empty, blocked, loading and error state tells the user what to do next.

## New information architecture
Sidebar (`constants/navigation.js`): the *Academic Planning* group collapses to **one link** → `/planning`.

| Old nav item / route | Fate |
|---|---|
| Planning Workflow (v2) `/planning/workflow` | becomes `/planning` (the cockpit) |
| Planning Console `/planning/console` (Pipeline, Settings, Capacity Policies, Section ID Rules, Course Ownership, Import tabs) | **deleted**; tabs relocated (below) |
| Course Allocation `/annexureStudent` | **deleted**; replaced by the *Allocation* stage |
| Planning Grid `/planning/grid` | **embedded** in *Sectioning* stage |
| Faculty Assignment `/planning/workspace` | **embedded** in *Faculty* stage |
| Dean Review `/planning/review` | **embedded** in *Final* stage ("Review & Approve") |
| Reports & Export `/planning/reports` | **embedded** in *Final* stage ("Reports") |

Where the Console's tabs go:

| Console tab | New home |
|---|---|
| Pipeline (Preflight, Demand, Copy-forward, Direct generate, Sectioning, Validate cards, LifecycleBar) | **deleted**. Preflight → Setup readiness; demand → Capacity "Freeze demand"; sectioning/validate → Sectioning stage actions |
| Settings (cycle config) | *Setup* → "Cycle defaults" section |
| Capacity Policies | already in *Capacity* stage (confirm in U4; delete the tab) |
| Section ID Rules | *Sectioning* → "Section IDs" tab |
| Course Ownership | *Faculty* → "Course owners" tab |
| Import (xlsx baseline) | *Setup* → "Prior cycle & baseline import" |

### Routes
```
/planning                         → redirect to last/open cycle, or empty state with "New cycle"
/planning/:cycleId                → redirect to the cycle's current stage
/planning/:cycleId/:stage         → stage screen   (stage ∈ setup|crosslist|allocation|review|electives|capacity|sectioning|faculty|final)
```
Old URLs (`/planning/workflow|console|grid|workspace|review|reports|home`, `/annexureStudent`) redirect to `/planning` for one release (U2), then are removed (U6). Stage slugs map to `stage_key` (`review`→`COURSE_REVIEW`).

### Cockpit layout
```
┌ Sidebar ┬──────────────────────────────────────────────────────────────┐
│ Academic│ AY 2027-28 ▾  [New cycle]                         ⚙  ?       │  ← CycleBar (only top bar)
│ Planning├───────────┬──────────────────────────────────────────────────┤
│         │ PREPARE   │ Allocation                    [Export] [Run …]   │  ← StageHeader (title, purpose,
│         │ ✓ Setup   │ Core is allocated; electives are only tagged.   │     one primary action, overflow ⋯)
│         │ ✓ Cross-  │ ┌ banner: blocked / stale / completed ─────────┐ │
│         │   listing │ └───────────────────────────────────────────────┘ │
│         │ ALLOCATE  │  stage body (grid / tables / drawers)            │
│         │ ● Alloc.  │                                                  │
│         │ ○ Review  │                                                  │
│         │ ○ Elective│                                                  │
│         │ ○ Capacity│                                                  │
│         │ BUILD     │                                                  │
│         │ ○ Section │                                                  │
│         │ ○ Faculty │                                                  │
│         │ ○ Final   │                                                  │
└─────────┴───────────┴──────────────────────────────────────────────────┘
```

## Role matrix
| Role (from `usePlanningScope`) | Sees | Can edit |
|---|---|---|
| `is_admin` | all stages | all (subject to stage state) |
| HOD (department scope) | *Faculty* (own department rows), *Final → Review* read-only | faculty entry & submit for own department |
| Dean (school scope) | *Final → Review & Approve* for own school, *Reports* | approve / return |
| other planners | read-only *Reports* | none |
Non-admin users never see Setup…Sectioning in the rail; `PlanningGuard` stays the server-backed check.

## Files in this package
- `01_INVENTORY_KEEP_MOVE_DELETE.md` — every file/route/table: keep, move, delete.
- `phases/U1…U8` — do in order.
- `UI_CLEANUP.sql` — database migration + cleanup (run by the user, see U8).
