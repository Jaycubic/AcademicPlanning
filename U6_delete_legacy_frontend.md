> Read `../00_README_START_HERE.md` and `../01_INVENTORY_KEEP_MOVE_DELETE.md` first. Depends on U1–U5 all merged and verified.

# U6 — Delete the legacy frontend
**Goal:** the old screens, components, services and routes are gone. Done in one commit so history shows a clean removal.

**Procedure for every file below:** (1) run the README grep rule; (2) if zero outside-the-set references → `git rm`; (3) if something still uses it, stop and move that code (do not leave a half-dead file).

**Delete — pages**
`pages/planning/PlanningConsole.jsx`, `PlanningEntryRedirect.jsx`, `PlanningHome.jsx`, `PlanningWorkflow.jsx` (replaced by `PlanningCockpit.jsx`), `PlanningGrid.jsx`, `FacultyAssignment.jsx`, `DeanReview.jsx`, `ReportsExport.jsx` (bodies moved in U5), `pages/AnnexureStudent.jsx`.

**Delete — components**
- `components/planning/console/` entire folder, after confirming every file is either moved (U3/U5) or listed for deletion in the inventory. If `SectioningPreviewTable.jsx` is used by the grid re-split, it was moved to `components/planning/grid/` in U5.
- `components/planning/guide/` entire folder (including `HelpButton`, `HelpDrawer`, `InfoTip`; U2 removed the `PageShell` import).
- `components/annexureStudentCourses/` entire folder (U1 moved `constants`/`FilterDrawer`).

**Delete — services/hooks/tests/fixtures**
`services/annexureStudentCoursesService.js`, `services/planning/guideService.js`, `hooks/planning/useStartContext.js`, `hooks/planning/useReadiness.js`, `services/planning/__fixtures__/readiness_*.json`, `services/planning/mock.js` (if unreferenced), and every `__tests__` file whose subject was deleted. **Trim** `pipelineService.js`, `generationService.js`, `workflowService.js` to methods still called.

**Edit**
- `App.jsx`: remove the lazy imports and routes for deleted pages and the **temporary redirects** from U2 (keep a single catch-all `/planning/*` → cockpit so bookmarks to `/planning/foo` don't 404).
- `constants/navigation.js`, `navUtils.test.js`: no references to removed hrefs.
- `utils/planning/describeError.js` mentions "Course Allocation" copy → update text to "Allocation stage".

**Verification (paste results in the PR)**
```
grep -rn "annexureStudentCourses\|/annexureStudent\|planning/console\|planning/grid\|planning/workspace\|planning/review\|planning/reports\|guideService\|components/planning/console\|components/planning/guide" Code/src | grep -v "^Code/src/services/planning/.*fixtures"
npm run build && npx vitest run
```
The grep must be empty (except legitimate stage-slug strings like `/planning/:cycleId/review`).
**Done when:** build and tests green; app has no route to any removed screen; bundle size is lower (note before/after in the PR).
