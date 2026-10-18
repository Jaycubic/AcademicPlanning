> Read `../00_README_START_HERE.md` first.

# W1 — Unblock the shell and add real empty states
**Goal:** `/planning` never shows an infinite spinner; an admin with no cycle can create one; v1 cycles don't dead-end.

1. **`hooks/planning/usePlanningQuery.js`** — add an options form while keeping the array-deps form working:
   `usePlanningQuery(key, fn, optionsOrDeps = [])` → `const opts = Array.isArray(x) ? { deps: x } : x`; `enabled = opts.enabled !== false`. When `enabled` is false: do not call `fn`; set `{ data: null, isLoading: false }`. Include `enabled` in the effect dependencies. Unit tests: a disabled query never calls `fn` and reports `isLoading=false`; the array form is unchanged.
2. **Cycle resolution** (new `hooks/planning/useSelectedCycle.js`, shared by all three screens): load `cycleService.list()`; selected = `?cycle=` → `localStorage['planning.cycleId']` → newest cycle with `workflow_version=2` → newest cycle. Persist the choice to localStorage and the URL. Returns `{ cycles, cycle, setCycleId, isLoading, error }`.
3. **Empty/error states** in the shared group screen (W2), before any stage renders:
   - loading cycles → `StageSkeleton`;
   - error → `StageError` with the message and **Retry**;
   - no cycles, admin → `StageEmpty`: "No planning cycle yet. Create one to start with Prepare." + **New cycle**;
   - no cycles, non-admin → "No planning cycle is open yet. It will appear here when it is.";
   - cycle selected but its stage list is empty → `StageError`: "This cycle has no stage records. Ask an administrator to run the stage backfill." (backfill SQL = block 007 of `WORKFLOW_MIGRATIONS.sql`).
   A stage component is **never** rendered with `cycle == null`.
4. **`components/planning/workflow/NewCycleDialog.jsx`** (spec in `ui_redesign/phases/U2`): name, academic year, Annexure academic year, prior cycle (auto-suggest), **Create**. Opens from the CycleBar and from the empty state. On success select the new cycle and go to `/planning/prepare?cycle=<id>`.
5. **Remove the v1 redirect** (the `useEffect` that sends `workflow_version !== 2` to `/planning/console`). Until the user runs `UI_CLEANUP.sql` block A, show a banner on such a cycle: "This is a legacy cycle. Ask an administrator to migrate it."; never navigate to a deleted route.
6. **Header copy:** remove "Academic Planning Workflow – 9-Stage Structured Academic Planning Process". Each screen's title is its own name (Prepare / Allocate / Build).
**Tests (vitest):** `usePlanningQuery` options; `useSelectedCycle` precedence; empty/error/skeleton rendering; `NewCycleDialog` validation and success path.
**Handover to user:** run `SELECT id, academic_year, status, workflow_version FROM app.plan_cycle;` and send the result; run `UI_CLEANUP.sql` block A if any `workflow_version = 1` remain.
**Done when:** `/planning` with zero cycles shows the empty state with **New cycle**; with cycle 6 present it loads without a spinner loop.
