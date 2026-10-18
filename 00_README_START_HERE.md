# Planning UI v3 — Three dedicated screens (Prepare · Allocate · Build)

**Supersedes** the "single cockpit with one vertical rail" in `ui_redesign/00_README` (§ New information architecture, Routes, Cockpit layout). Everything else in `ui_redesign/` (deleting legacy screens, backend/DB cleanup) still stands.

## What your screenshot shows (current state)
1. The page title is still "Academic Planning Workflow – 9-Stage…", the rail shows only the label *WORKFLOW STAGES* with no stages, the cycle picker says *Select cycle*, and the body is an endless spinner. Nothing can be done from this screen, so **allocation is unreachable** (the old Course Allocation page was deleted in U6; its replacement, the Allocation stage, lives behind this broken shell).
2. One screen holds all nine stages. You asked for three screens in workflow order.

## Cause of the dead screen (verified in the uploaded code, to be re-verified in your repo)
| # | Finding | Evidence |
|---|---|---|
| C1 | `usePlanningQuery(key, fn, deps)` has no `enabled` option, but `PlanningWorkflow.jsx` (line ~96) passes `{ enabled: !!selectedCycleId }` as the third argument. It is treated as dependency data and ignored, so the stage query always runs and always starts in `isLoading: true`. | `hooks/planning/usePlanningQuery.js` |
| C2 | No empty state: with no usable cycle, `selectedCycleId` is null, `stages` is `[]`, and the shell still renders a stage body (`SetupStage`) with `cycle = null`, which spins forever. | `PlanningWorkflow.jsx` |
| C3 | `PlanningWorkflow.jsx` redirects any cycle whose `workflow_version !== 2` to `/planning/console`, a page U6 deleted. Cycle 6 is still `workflow_version = 1` until `UI_CLEANUP.sql` block A is run. | `useEffect` near line 70 |
| C4 | There is no **New cycle** button in the new shell (it only existed in the deleted Console), so an empty system has no way forward. | screenshot |
Quick check for the user: browser **Network** tab → `GET /api/planning/cycles` (empty array? `workflow_version` values?). In pgAdmin: `SELECT id, academic_year, status, workflow_version FROM app.plan_cycle ORDER BY id;` and `SELECT cycle_id, count(*) FROM app.plan_stage_state GROUP BY 1;` (expect 9 per cycle).

## The three screens
The existing pill bar (`components/layout/ContextualNavBar.jsx`) already renders the children of the active sidebar group as pills (it is the bar in your first screenshot). So:

**Sidebar:** *Academic Planning* is a **group** again with three children → pills at the top of every planning page:

| Pill | URL | Stages (tabs inside) | Who |
|---|---|---|---|
| **Prepare** | `/planning/prepare` | 1 Setup · 2 Cross-listing | admin |
| **Allocate** | `/planning/allocate` | 3 Allocation · 4 Course review · 5 Electives · 6 Capacity | admin |
| **Build** | `/planning/build` | 7 Sectioning · 8 Faculty · 9 Final | admin; HOD/Dean see only their parts |

Each screen has the **same four zones**:
```
[ pills: Prepare | Allocate | Build ]                          ← ContextualNavBar (existing)
Allocate                                     AY 2027-28 ▾  [New cycle]   ← CycleBar
Progress:  ✓ Prepare 2/2   ● Allocate 1/4   ○ Build 0/3               ← ProgressStrip (clickable)
[ 3 Allocation ✓ ][ 4 Course review ● ][ 5 Electives ○ ][ 6 Capacity 🔒 ]   ← StageTabs (this group only)
────────────────────────────────────────────────────────────────────
 Course review   ● In progress           [ Export ]  [ Primary action ]  ← StageHeader (fixed slots)
 One-line purpose · ▸ How this stage works
 [ banner: blocked / stale / completed ]
 stage body
 ──────────────  ← Back: Allocation                Next: Electives →  ← StageFooter
```
Rules: numbering 1–9 continues across screens; status is one of **Done ✓ · In progress ● · Not started ○ · Blocked 🔒 · Stale ⚠** (same icons in StageTabs and ProgressStrip); **Export is always immediately left of the primary action**, same position on all nine stages; one primary action per stage; only the active stage is mounted.

## Files
- `phases/W1_unblock_and_empty_states.md` — fix C1–C4 first. **Do this before anything else.**
- `phases/W2_three_screen_architecture.md` — routes, nav, shared components.
- `phases/W3_prepare_screen.md` — Setup + Cross-listing (rules are already in the database).
- `phases/W4_allocate_screen.md` — make allocation reachable and the four-stage flow smooth.
- `phases/W5_build_screen.md` — Sectioning, Faculty, Final as tabs of one screen.
- `phases/W6_verification.md` — checklist and rollout.
IDE rules are the same as in `ui_redesign/00_README_START_HERE.md` (no DB access, preserve CRLF, grep before deleting, build + tests green per phase). The uploaded code predates your U-phase edits, so **confirm every file/line reference against the actual repo** before editing.
