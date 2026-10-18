> Read `../00_README_START_HERE.md` first. Depends on W2, W3.

# W4 — Allocate screen: 3 Allocation · 4 Course review · 5 Electives · 6 Capacity
Route `/planning/allocate[/allocation|/review|/electives|/capacity]`. Admin only. **This is where allocation lives again.**

## Why allocation felt "gone" and how to guarantee it is reachable
- The old *Course Allocation* page was removed on purpose (U6). Its replacement is the **Allocation** tab of this screen, but it was unreachable because the shell was dead (W1).
- Even when reachable, **Run allocation** needs: Setup completed → Cross-listing completed → Allocation stage open. The UI must never leave the admin guessing:
  1. The **Run allocation** button is **always visible**; when its prerequisites are missing it is disabled with a chip beside it: "Waiting for: Cross-listing (Agree & continue)" + a link that goes straight there.
  2. Opening Allocation auto-starts the stage (W2) so "stage not open" never blocks.
  3. While the job runs: progress bar (`JobProgress`); on failure: the error text and **Retry**; the backend worker must be registered (verify `workers/planning/allocationHandler.js` is loaded by `registry.js` and Redis/BullMQ is up; the UI shows "Allocation service unavailable" if the enqueue call fails).
  4. After success a green banner: "Allocation finished. Continue to Course review →".

## Stage specs (summary; full per-stage UX is in `ui_redesign/phases/U4_allocate_group_screens.md`)
| Tab | Body | Stats | Primary action |
|---|---|---|---|
| 3 Allocation | the old Course Allocation grid: search, filters, segmented **All · Allocated · Elective tags · Conflicts**, student detail modal. **No stats cards** | none (one muted "Last run…" line) | **Run allocation** → then **Complete allocation** |
| 4 Course review | By course / By batch, drop · freeze · reactivate with reason, Core locked, projected headcount | 6 tiles | **Complete review** |
| 5 Electives | tabs Courses · Students · Selections (ElectivesSelection import) · Needs re-selection · Credit shortfall; force-allocate | 5 tiles | **Complete electives** |
| 6 Capacity | capacity per course, expected sections, reconcile, drift | 4 tiles | **Freeze demand** |
Export (left of the primary action) exports the current stage with the current filters.

## Flow details that remove friction
- **Next/Back footer** between the four tabs; **Next** is enabled after the stage is completed. Completing a stage shows a toast with the next step.
- **Staleness:** if Cross-listing is reopened after allocation, the Allocation tab and the pill show ⚠ with "Re-run allocation"; locked admin decisions are preserved by the engine (rule R3).
- **Core protection:** every Core row/course shows a lock icon; actions are disabled with the tooltip "Core courses cannot be dropped or removed".
- **Elective-specific:** Course review never shows elective student lists; those are in Electives. Electives tab shows an inline hint "Electives are tagged, not allocated. Students pick them, or you force-allocate."
- **Performance:** all grids server-paginated (50/page default); Export streams (ExcelJS).
**Tests (vitest):** Run button states for each missing prerequisite; auto-start on open; success banner; Next enablement; stale badge after upstream reopen.
**Done when:** from a fresh cycle an admin can reach Allocation, run it, and move through Review → Electives → Capacity using only Next buttons and the pills.
