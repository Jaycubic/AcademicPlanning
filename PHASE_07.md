> **Before you start:** read `00_README_START_HERE.md` (rules R1–R6, assumptions A1–A5, architecture). SQL for this project is in `../WORKFLOW_MIGRATIONS.sql`.
> [← PHASE_06.md](PHASE_06.md) · [PHASE_08.md →](PHASE_08.md)

# Phase 7 — ALLOCATION stage screen (the current allocation grid, kept plain)
**Goal:** keep the look of `AnnexureStudent.jsx` but **without the stats cards**, inside the workflow, over `plan_allocation`.
**Frontend**
- Extract from `Code/src/pages/AnnexureStudent.jsx` into `stages/AllocationStage.jsx` (copy, don't delete the old page): keep the toolbar, search, column filters, filter drawer, active filter chips, student detail modal, context menu, pagination. **Remove `<StatsBar …/>`** entirely. Replace the "Populate" criteria modal by a single **Run allocation** button (disabled until CROSSLIST completed) with a progress bar fed by the job socket (`services/planning/socket.js`, `JobProgress.jsx`).
- Grid columns: Student, Batch, Semester, Course, Title, Credits, Attribute, Category, Source (Major/Minor/…), **Status chip** (Allocated, Eligible, Selected, Forced, Blocked, Removed; an amber dot when `conflict_with` is set and not acknowledged) and a conflict marker with tooltip of `conflict_with`. Default filter: `status = ALLOCATED`; a segmented control switches All / Allocated / Eligible electives / Conflicts.
- `StudentDetailModal`: two sections — *Allocated core* and *Elective options (tagged)* — plus conflicts. Read-only here; electives are acted on in P9.
- A single muted line under the toolbar after a run: "Last run <time>: N core rows · M elective tags · K conflicts" (text, not cards). Conflicts open `ConflictsDrawer.jsx` with **Acknowledge** (Core) actions.
- Services: `allocationService.js`. Backend query builder: new `service/planning/allocation/allocationQueryBuilder.js` modelled on `utils/annexureStudentCoursesQueryBuilder.js` (same filterable columns + `status`, `alloc_class`).
- Export: sheets *Allocated core (all rows)*, *Elective tags*, *Conflicts*, *Students without rows*.
**Tests (vitest):** grid renders without stats row; status filter; run button gating.
**Done when:** screen looks like the existing one minus cards; export row counts equal on-screen totals.
