> Read `../00_README_START_HERE.md` and `../01_INVENTORY_KEEP_MOVE_DELETE.md` first.

# U1 — Decouple shared code (prerequisite for every deletion)
**Goal:** nothing that survives imports from a file that will be deleted. No visible change.
**Why:** `components/planning/tokens.js` re-exports from `components/annexureStudentCourses/constants`, and `components/planning/grid/GridFilterDrawer.jsx` imports `FILTERABLE_COLUMNS`, `COLUMN_LABELS` and `FilterDrawer` from the same folder. Deleting that folder now would break the grid and every page using tokens.

**Steps**
1. Move `components/annexureStudentCourses/constants.js` → `components/planning/constants.js` (keep export names `TOKENS`, `STAT_ACCENTS`, `FILTERABLE_COLUMNS`, `COLUMN_LABELS`). Update `components/planning/tokens.js` to re-export from `./constants`. Update `GridFilterDrawer.jsx` import.
   - `FILTERABLE_COLUMNS`/`COLUMN_LABELS` describe the old ledger columns. If the grid does not need them, replace with the grid's own column list in `components/planning/grid/columns.js` instead of moving them.
2. Move `components/annexureStudentCourses/FilterDrawer.jsx` → `components/planning/FilterDrawer.jsx` (it is generic). Update `GridFilterDrawer.jsx`. Also check `components/planning/workflow/allocation/*` and `pages/planning/workflow/stages/AllocationStage.jsx` for any import from the old folder (the grep today shows none; confirm).
3. Run the grep rule for `annexureStudentCourses` across `src/`; the only remaining hits must be inside `components/annexureStudentCourses/`, `pages/AnnexureStudent.jsx`, `services/annexureStudentCoursesService.js`.
4. Same check for `components/planning/guide/` and `components/planning/console/`: list every importer outside those folders (e.g. `PageShell` → `HelpButton`; `hooks/planning/useStartContext|useReadiness` → `guideService`; `NextStepBanner` mounted by a layout?). Record them in the PR description; U2 removes them.
**Tests:** `npm run build` and `npx vitest run` green; open the existing Planning Grid and confirm filters still work.
**Done when:** the grep in step 3 is clean; no behaviour change.
