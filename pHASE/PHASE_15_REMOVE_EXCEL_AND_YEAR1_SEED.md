# PHASE 15 — Remove Excel from the Product; One-Time First-Year Plan Seed

**Owner:** Member C (UI removal) + Member B (backend removal, seed)  **Needs:** P12 merged (P13 recommended first)
**Decision:** the purpose of this system is to **eliminate** Excel planning. Showing an *Import Excel* tab, a *Parity* report and "Excel copy" years tells users we do not trust the system. So:
1. **Remove** Excel upload, Parity/golden checks and every "Excel copy / baseline" mention from the UI and the API.
2. **Keep Excel as an output** (Reports → *Export to Excel*) — that is for sharing, not for input.
3. **One exception — a one-time First-Year plan seed**, because first-year classes are copied from last year and last year's first-year plan only exists in Excel. It lives in **Planning References → Foundation Core Records** (not in the Planning Console). After the first cycle is locked, copy-forward uses the system's own previous cycle and Excel is never needed again.
4. **Comparison with Excel** moves to an offline Python tool (Phase 16) that users never see.

> **Antigravity prompt header:** *This is a deletion-and-cleanup phase. Remove exactly what is listed, move (do not rewrite) legacy scripts, keep Excel EXPORT working, and prove completeness with the grep gates in §6. Do not touch the unrelated files that merely contain the word "baseline" (`FaceDetectionCamera.jsx`, `PhotoIdDashboard.jsx`, `StatBreakdownCard.jsx`).*

---

## 1. Frontend removal (Member C)

**Delete files**
```
src/components/planning/console/ImportTab.jsx
src/components/planning/reports/ParityTab.jsx
src/components/planning/reports/GoldenChecks.jsx
src/services/planning/__fixtures__/parity_golden.json
src/services/planning/__fixtures__/parity_diff.json
```
**Edit (remove only the Excel/baseline/parity parts; keep everything else)**

| File | Edit |
|---|---|
| `src/pages/planning/PlanningConsole.jsx` | Remove the **Import** `<Tab>` and its `<TabPanel>`, the `ImportTab` import, and any `?tab=import` handling. Console tabs become: **Pipeline · Settings · Capacity Policies · Section ID Rules · Course Ownership** (P13). |
| `src/pages/planning/ReportsExport.jsx` | Remove `ParityTab` import/render, `loadGoldenParity`, golden state, the `cycle?.is_baseline` effect. Tabs: Summary · Unique Courses · Faculty Sufficiency · Faculty Load · Faculty List · Timetable Readiness · Activity. |
| `src/components/planning/reports/ReportsTabs.jsx` | Remove `{ id:'parity', label:'Parity' }`. |
| `src/components/planning/reports/SummaryTab.jsx` | Remove the golden "Matches Excel ✓" badge and its props. |
| `src/components/planning/reports/__tests__/reports.test.jsx` | Delete parity/golden test cases. |
| `src/components/planning/CycleSwitcher.jsx` | Remove the "Excel copy"/BASELINE tag and tooltip; **filter out** cycles with `is_baseline` from the list. Caption stays "Planning year". |
| `src/components/planning/PageShell.jsx` | Remove the baseline/read-only-Excel banner (keep the *locked* banner and the engine-offline banner). |
| `src/pages/planning/PlanningGrid.jsx` | Remove baseline banner / `is_baseline` branches. |
| `src/components/planning/guide/NextStepBanner.jsx`, `…/guide/*` | Remove baseline branches (a baseline cycle can no longer be selected). |
| `src/hooks/planning/usePlanningCycle.js` | Remove `is_baseline` from `isLocked`; default cycle = latest cycle (baselines are already excluded by the API, §2). |
| `src/components/planning/console/CopyForwardModal.jsx` | Remove "baseline" wording. Source options: **Previous planning year** · **First-year plan seed (Foundation Core Records)** · **Start empty**. Add the seed hint of §4.3. |
| `src/components/planning/console/CreateCycleModal.jsx`, `SettingsTab.jsx` | Remove baseline/Excel wording. |
| `src/utils/planning/editPermissions.js` + `__tests__/editPermissions.test.js` | Remove the `"Baseline plans are read-only"` rule and its tests. |
| `src/utils/planning/helpContent.js`, `journey.js` | Remove the "Excel copy years" paragraph in *What is a planning cycle?* (§6.2 of P11) and any parity/golden/import help. Replace the removed paragraph with: *"Each cycle is independent. Finished (locked) plans are kept as a record and can be used as the starting point for the next year."* |
| `src/services/planning/pipelineService.js` | Remove `importXlsx`. |
| `src/services/planning/reportService.js` | Remove `parity`. |
| `src/services/planning/types.js`, `__fixtures__/cycles.json`, `readiness_*.json`, `start_context.json` | Remove `is_baseline` fields/baseline items. |

**Keep (do not remove):** `ExportDialog`, `useExport`, `reportService.startExport/downloadExport` — **Export to Excel stays.** Wording: button label **"Export to Excel"** is fine; there must be no other use of the word *Excel* except in §4's seed screen.

---

## 2. Backend removal (Member B)

**Routes / handlers**
| File | Change |
|---|---|
| `routes/planningPipelineRoutes.js` | Remove `POST /import/xlsx` (and the P12 temporary alias if any). |
| `controllers/planning/pipelineController.js` | Remove `enqueueXlsxImport` and the multer setup used only for it. |
| `workers/planning/demandHandler.js` | Remove the `XLSX_IMPORT` registration. |
| `routes/planningReportRoutes.js`, `controllers/planning/reportController.js` | Remove `GET /cycles/:id/parity`. Keep summaries, faculty-*, `export`, `timetable-feed`, `audit`. |
| `service/planning/guide/{startContext,readiness,readinessRules}.js`, `permissionGate.js`, `preflightService.js` | Remove baseline-specific branches **except** keep one safeguard: `permissionGate` still denies edits on `is_baseline` cycles (harmless for any legacy row). |
| `controllers/planning/cycleController.js` → `listCycles` | Exclude `is_baseline = true` by default; `?include_baseline=1` allowed for admins (engineers only). `startContext.suggested.prior_cycle_id` must also ignore baseline cycles. |

**Move to `tools/legacy_excel/` (outside the server runtime; no `require` from server code)** — `git mv`:
```
server/service/planning/xlsxImportService.js
server/service/planning/reports/parity.js
server/service/planning/reports/goldenBaseline.json
server/scripts/planning/verifyBaseline.js
server/scripts/planning/verifyGolden.js
server/scripts/planning/seedCourseOwnersFromXlsx.js
server/service/planning/__tests__/xlsxImport.test.js        (and the parity cases inside reports.test.js)
```
Add `tools/legacy_excel/README.md`: "Not used by the application. Kept for one release as reference for `tools/plan_compare` (Phase 16). Delete after Phase 16 sign-off."

**Data cleanup scripts (new, idempotent, dry-run by default)**
- `server/scripts/planning/dropBaselineCycles.js [--confirm]` — lists `plan_cycle WHERE is_baseline` (id, academic_year, #offerings, #sections), and with `--confirm` deletes them (FK `ON DELETE CASCADE` removes offerings/sections/faculty). Prints counts.
- `server/scripts/planning/purgeExcelOwners.js [--confirm]` — `DELETE FROM app.plan_course_owner WHERE source = 'XLSX'` (these were Excel-seeded; ownership now comes from the Annexure, P13).

**Keep:** `exceljs`, `xlsxExporter.js`, `exportStore.js`, `exportHandler.js` (export), and the `multer` dependency if used elsewhere.

---

## 3. What the user now sees (target state)
- **Planning Console tabs:** Pipeline · Settings · Capacity Policies · Section ID Rules · Course Ownership.
- **Reports tabs:** Summary · Unique Courses · Faculty Sufficiency · Faculty Load · Faculty List · Timetable Readiness · Activity. Button *Export to Excel*.
- No "Excel copy" years, no Parity, no golden checks, no upload dialog in Planning.

---

## 4. The one-time First-Year plan seed

### 4.1 Why Foundation Core Records
`app.foundation_core_planning` already stores *a previous year's fixed plan* (columns: `academic_year, batch, semester, course_code, course_title, credits, section_id, capacity, major, minor, faculty_name, regular_visiting, department, area, school`) and the copy-forward service already reads it (`source:'FOUNDATION_CORE_PLANNING'`, P2 §6). The existing page **Planning References → Foundation Core Records** (`/foundation-core-planning`) already has an import controller (`importFoundationCorePlanningController.js`). We **reuse** them — no new table, no new menu.

### 4.2 Changes (Member B backend, Member C UI)
1. **Verify first:** upload the real planning sheet to the existing importer on a dev DB. If it accepts the 20-column layout (A–T of the planning sheet), no mapper is needed. If not, add `?mode=PLANNING_SHEET` to the importer that maps columns by **header name** (`Academic Year, Batch, Semester, Course Code, Course Title, Credits, Section ID, Capacity, Major, Minor, Area, Department, School, PF Regular/Visiting, Primary Faculty Name, …`) — reuse the header-detection and cell-value helper from the legacy `xlsxImportService` (copy the helper, don't import it).
2. **Row filter (so only fixed classes enter):** import a row only when **(a)** its batch matches the first-year cohort pattern `^(UGLE|BDES)\d{4}/(UGLE|BDES)\d{4}$`, **or (b)** it is Foundation Core (`major`/`minor` = `Foundation Core` or `area` = `FOUNDATION CORE`, case-insensitive). Checkbox **"Also include postgraduate programmes (PGB, PGC, PGPEI, MSC, PHD)"** (default **off**). Everything else is **ignored and counted** — the engine calculates it from Major/Minor.
3. **Result summary (UI dialog):** `rows read · imported · ignored (calculated by the system) · ignored postgraduate · rows without Section ID · distinct courses`; plus a note "These classes will be copied into the next planning year."
4. **Academic year field:** the *source* year the sheet describes (default: previous academic year, e.g. `AY 2026-27`). Re-importing the same year **replaces** that year's rows (confirm dialog, shows existing row count).
5. **UI placement:** a button **"Import first-year plan (one-time)"** in the page header of Foundation Core Records, with helper text: *"Use this once, to bring last year's first-year classes into the system. From the next year onwards the system copies them from the previous planning year automatically."* Admin only. Remove any other Excel upload entry points elsewhere in Planning.
6. **Dedup/validation:** reject rows with non-numeric credits (reported, not silently dropped); normalise semester labels (`Term-4` → `Term 4`) with the shared `normalizeSemester`; trim names.

### 4.3 Guidance in the planning flow (small additions)
- `GET /start-context` (P10) gains `seed_sources: { prior_cycle: {id,label,status}|null, foundation_core: [{academic_year, rows, batches}] }` (non-baseline cycles only).
- `StartPlanningWizard` step 2 default: prior cycle if present → else Foundation Core seed (shows year + row count) → else the info alert *"No previous plan found. Upload last year's first-year plan once"* with a link to `/foundation-core-planning`, plus the choice **Start empty**.
- `readiness.COPY_FORWARD`: when no source exists → state `NEEDS_ATTENTION` with that same message and the link CTA; when `OPTIONAL` (start empty chosen) → unchanged.
- After the first cycle is **locked**, `suggested.prior_cycle_id` = that cycle (already the P10 rule), so the seed is never needed again.

---

## 5. Open question to ask the client (record the answer in the PR)
**How are postgraduate / MSc / PhD classes planned for the first year of the system?** Today they are copied from last year. If they are also only in Excel, the seed must include them (checkbox on). If the client prefers the engine to generate them, they need an Annexure + Major/Minor equivalent. Default shipped: **off** (first-year + Foundation Core only).

---

## 6. Verification gates (paste output in the PR)
```bash
# Frontend — must print nothing (allow-listed unrelated files excluded)
grep -rniE "parity|golden|is_baseline|baseline|excel copy|importXlsx|ImportTab" Code/src --include=*.js --include=*.jsx \
  | grep -vE "FaceDetectionCamera|PhotoIdDashboard|StatBreakdownCard"
# Frontend — "Excel" may appear ONLY in export UI and the seed screen:
grep -rniw "excel" Code/src/components/planning Code/src/pages/planning | grep -viE "export"
# Backend — must print nothing outside tools/legacy_excel:
grep -rniE "xlsxImport|parity|goldenBaseline|XLSX_IMPORT|import/xlsx" server --include=*.js | grep -v node_modules | grep -v legacy
npm run test:planning:contract        # (P12) still 0 unmatched
node server/scripts/planning/smoke.js # (P12) still all ✓
```
Manual: Console shows 5 tabs; Reports shows 7 tabs; cycle dropdown has no "Excel copy"; **Export to Excel** still downloads a workbook; Foundation Core Records shows the seed import and its summary dialog; Start wizard shows the seed guidance when no prior cycle exists.

## 7. Acceptance
- [ ] All three grep gates return nothing; contract test and smoke test green.
- [ ] No Excel **upload** exists anywhere except the Foundation Core seed.
- [ ] Legacy scripts live only in `tools/legacy_excel/` and nothing in `server/` requires them.
- [ ] `dropBaselineCycles` and `purgeExcelOwners` run in dry-run and with `--confirm` on a dev DB; counts printed.
- [ ] A fresh year can be planned **end to end with no Excel at all** (use "Start empty" or the prior cycle) — verified by the smoke script plus a manual run.
