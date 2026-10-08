# PHASE 7 — UI Shell, Navigation Restructure, Planning Console, Planning Grid (admin)

**Owner:** Member C  **Needs:** P1–P4 merged (all done)  **Blocks:** P8, P9-UI
**Read first:** `00_UI_OVERVIEW.md` (all), then these **existing** files only: `src/constants/navigation.js`, `src/components/layout/{Sidebar,ContextualNavBar,Layout}.jsx`, `src/App.jsx`, `src/pages/AnnexureStudent.jsx`, `src/components/annexureStudentCourses/{constants.js,StatsBar.jsx,StatBreakdownCard.jsx,StudentsTable.jsx,FilterDrawer.jsx,ActiveFilterChips.jsx,ContextMenu.jsx,PopulationCriteriaModal.jsx}`, `src/services/foundationCorePlanningService.js` (device-id pattern). Backend contract: `PHASE_4_PLANNING_GRID_API.md` §2–§3 and `PHASE_3_RUST_SECTIONING_ENGINE.md` §7.

> **Antigravity prompt header:** *Implement Phase 7 exactly as specified. Visual style must be copied from `AnnexureStudent.jsx` and its sub-components (tokens, spacing, table/skeleton patterns). Do not add UI libraries. Do not edit files outside the Owns/Edits lists. After each Task run `npm run lint && npm run build`.*

---

## 1. Owns / Edits

**Edit (existing)**
```
src/constants/navigation.js
src/components/layout/Sidebar.jsx            (2 small edits, Task 1.3)
src/components/layout/ContextualNavBar.jsx   (2 small edits, Task 1.3)
src/components/layout/Layout.jsx             (1 small edit, Task 1.3)
src/App.jsx                                  (one marked block, Task 2)
src/components/annexureStudentCourses/ActiveFilterChips.jsx   (make column-agnostic ONLY if it isn't already; keep default behaviour identical — Task 4.3)
vite.config.js, package.json                 (Vitest devDependencies, Task 7)
server/service/planning/gridQueryBuilder.js  (BACKEND micro-change #1: add `offering_id` and `section_id_missing=true` filters to GET /cycles/:id/sections — ~6 lines + test)
server/controllers/planning/ownerController.js (BACKEND micro-change #2: `unresolved=true` filter on GET /course-owners — 5 lines + test)
```
**Create**
```
src/constants/navUtils.js
src/services/planning/{http.js,socket.js,cycleService.js,pipelineService.js,gridService.js,jobService.js,lookupService.js,types.js,mock.js}
src/services/planning/__fixtures__/*.json
src/hooks/planning/{usePlanningQuery.js,usePlanningCycle.js,usePlanningScope.js,usePlanningJob.js,useDebounced.js,useSectionsQuery.js}
src/utils/planning/{describeError.js,sectionIdPreview.js,gridParams.js,csvPaste.js}
src/components/planning/{tokens.js,PageShell.jsx,CycleSwitcher.jsx,StatusChip.jsx,SourceBadge.jsx,StatTile.jsx,EmptyState.jsx,ConfirmDialog.jsx,JobProgress.jsx,FindingsList.jsx,ColumnPicker.jsx,PlanningGuard.jsx,FilterBar.jsx,DataTable.jsx}
src/components/planning/console/{CycleList.jsx,CreateCycleModal.jsx,LifecycleBar.jsx,PipelineTab.jsx,PreflightCard.jsx,DemandCard.jsx,CopyForwardCard.jsx,CopyForwardModal.jsx,SectioningCard.jsx,SectioningPreviewTable.jsx,ValidateCard.jsx,SettingsTab.jsx,PoliciesTab.jsx,SectionIdRulesTab.jsx,OwnersTab.jsx,ImportTab.jsx}
src/components/planning/grid/{GridToolbar.jsx,GridStats.jsx,SectionsTable.jsx,OfferingsTable.jsx,columns.js,RowActionsMenu.jsx,SectionEditModal.jsx,OfferingEditModal.jsx,ResplitModal.jsx,AddSectionModal.jsx,MergeModal.jsx,UnmergeConfirm.jsx,HistoryDrawer.jsx,BulkBar.jsx,GridFilterDrawer.jsx}
src/pages/planning/{PlanningConsole.jsx,PlanningGrid.jsx}
src/pages/planning/{FacultyAssignment.jsx,DeanReview.jsx,ReportsExport.jsx}     ← PLACEHOLDERS only (EmptyState "Coming in P8/P9"); P8/P9 replace the bodies
src/**/__tests__/*.test.js(x)
```

---

## 2. Task 1 — Navigation restructure (do FIRST; merge alone as its own PR)

### 1.1 `src/constants/navUtils.js` (pure, tested)
```js
export const isChildActive = (child, pathname) => {
  const prefixes = child.activePrefixes ?? [child.href];
  return prefixes.some(p => p === pathname || (p !== '/' && pathname.startsWith(p + '/')));
};
export const findActiveGroup = (navData, pathname) =>
  navData.find(item => item.type === 'group' && item.children.some(c => isChildActive(c, pathname)));
export const pickLandingHref = (group, role) =>
  (group.children.find(c => c.roles.includes(role) && c.landingRoles?.includes(role))
   ?? group.children.find(c => c.roles.includes(role))
   ?? group.children[0]).href;
```
Tests: `/annexure` does **not** activate `/annexureStudent`; `/planning/grid/anything` activates the grid child; `pickLandingHref` returns the landing child for `Faculty`.

### 1.2 `navigation.js` — replace the **Academic Planning** group and add **Planning References**; move Negative Prerequisites and Course Area Master
Add imports (all exist in `@heroicons/react/24/outline` v2): `Cog8ToothIcon, TableCellsIcon, UserPlusIcon, DocumentChartBarIcon, CircleStackIcon`.
Replace the group with:
```js
{
  type: 'group', name: 'Academic Planning', icon: AcademicCapIcon,
  children: [
    { name: 'Course Allocation',  href: '/annexureStudent',     icon: CalendarIcon,                roles: ['admin','Faculty'] },
    { name: 'Planning Console',   href: '/planning/console',    icon: Cog8ToothIcon,               roles: ['admin'], landingRoles: ['admin'], activePrefixes: ['/planning/console'] },
    { name: 'Planning Grid',      href: '/planning/grid',       icon: TableCellsIcon,              roles: ['admin'], activePrefixes: ['/planning/grid'] },
    { name: 'Faculty Assignment', href: '/planning/workspace',  icon: UserPlusIcon,                roles: ['admin','Faculty','user','AdminLite'], landingRoles: ['Faculty','user','AdminLite'], activePrefixes: ['/planning/workspace'] },
    { name: 'Dean Review',        href: '/planning/review',     icon: ClipboardDocumentCheckIcon,  roles: ['admin','Faculty','user','AdminLite'], activePrefixes: ['/planning/review'] },
    { name: 'Reports & Export',   href: '/planning/reports',    icon: DocumentChartBarIcon,        roles: ['admin','Faculty','user','AdminLite'], activePrefixes: ['/planning/reports'] },
  ],
},
// Academic Audit group stays where it is; ADD as its LAST child:
//   { name: 'Negative Prerequisites Records', href: '/negative-courses', icon: XMarkIcon, roles: ['admin','Faculty','user'] },
{
  type: 'group', name: 'Planning References', icon: CircleStackIcon,
  children: [
    { name: 'Annexure Records',          href: '/annexure',                 icon: DocumentIcon,  roles: ['admin','Faculty','user'] },
    { name: 'Major & Minor Records',     href: '/majorminor',               icon: AcademicCapIcon, roles: ['admin','Faculty'] },
    { name: 'Foundation Core Records',   href: '/foundation-core-planning', icon: BookOpenIcon,  roles: ['admin','Faculty','user'] },
    { name: 'Course Area Master',        href: '/coursearea-master',        icon: BookOpenIcon,  roles: ['admin','Faculty','user'] },
  ],
},
```
Order inside `NAVIGATION_DATA`: Dashboard → My Profile → My Payments → **Academic Planning → Academic Audit → Planning References → Academic Master** → Faculty Admin → Course Feedback → Sports Admin → Miscellaneous → Users → Settings. Remove `CourseAreaMaster Records` from *Academic Master* and the `Negative Prerequisites` line from the old planning group. **Do not change any `href`.** Keep existing role arrays on moved items exactly as they were.

### 1.3 Make the three layout files prefix-aware (the exact-match bug, OVERVIEW §2.1)
- `Sidebar.jsx` → inside `NavItem`: replace the `isActive` memo body for groups with `item.children.some(c => isChildActive(c, location.pathname))` (non-group: `location.pathname === item.href`); replace `targetHref` computation for groups with `pickLandingHref(item, user?.role)`. Import from `../../constants/navUtils`.
- `ContextualNavBar.jsx` → `activeGroup = findActiveGroup(NAVIGATION_DATA, location.pathname)`; per-pill `isActive = isChildActive(child, location.pathname)`.
- `Layout.jsx` → `hasContextualBar = !!findActiveGroup(NAVIGATION_DATA, location.pathname)`.
No other behavioural change. **Check:** `/annexure`, `/majorminor`, `/negative-courses` all still show their bar; Negative Prerequisites now shows under *Academic Audit* pills; Planning References pills render horizontally; `/planning/grid?cycle=3` keeps the Academic Planning bar with *Planning Grid* highlighted.

---

## 3. Task 2 — Routes (`App.jsx`, one marked block)
Add lazy imports next to the others and `Navigate` to the router import; add inside the protected `<Route element={<ProtectedRoute><Layout/></ProtectedRoute>}>`:
```jsx
{/* ===== PLANNING ENGINE (Phase 7 owns this block) ===== */}
<Route path="/planning" element={<Navigate to="/planning/console" replace />} />
<Route path="/planning/console"   element={<PlanningConsole />} />
<Route path="/planning/grid"      element={<PlanningGrid />} />
<Route path="/planning/workspace" element={<FacultyAssignment />} />
<Route path="/planning/review"    element={<DeanReview />} />
<Route path="/planning/reports"   element={<ReportsExport />} />
{/* ===== END PLANNING ENGINE ===== */}
```
`PlanningConsole` and `PlanningGrid` are wrapped internally with `<PlanningGuard require="admin">`.

---

## 4. Task 3 — Service layer & hooks

### 3.1 `services/planning/http.js`
`api(method, url, {params,data,signal,headers})`: axios instance `baseURL:'/api/planning'`, `withCredentials:true`, header `x-device-id` (copy `getDeviceId` from `foundationCorePlanningService.js` into `http.js`; do not import from it). Success → return `res.data` (the `{data, meta}` envelope). Failure → throw `PlanningApiError{status, code: err.response?.data?.code ?? (status===0?'NETWORK':'UNKNOWN'), message, details, data}`. **Multipart helper** `upload(url, formData)` (no JSON content-type). Mock switch: if `import.meta.env.VITE_PLANNING_MOCK==='true' || location.search.includes('mock=1')` → every service function returns the JSON from `__fixtures__/` via `mock.js` after `await sleep(250)`.

### 3.2 Service files (thin; one exported object each; signatures are the contract with pages)
```
cycleService:    list(), get(id), create(body), update(id,body), transition(id,{to,reason}),
                 getPolicies(id), putPolicies(id,policies), getRules(), putRules(rules),
                 listOwners(params), putOwner(code,body), bulkOwners(rows)
pipelineService: preflight(id), runDemand(id), runCopyForward(id,opts), importXlsx(formData),
                 previewSectioning(id,body), generateSections(id,body), validate(id,body), engineHealth()
gridService:     listOffering(id,params), listSections(id,params), unique(id,column,search), getOffering(id),
                 patchSection(pk,body), patchOffering(id,body), resplit(id,body), addSection(id,body),
                 cancelSection(pk,{hard}), merge(body), unmerge(pk), reletter(id,{preview}), bulkUpdate(body), history(pk)
jobService:      get(jobId)
lookupService:   schools(), departments(), areas(), academicYears()   // legacy raw endpoints, normalised to [{id,name,...}]
```
`socket.js`: singleton `io({path:'/socket.io', transports:['websocket']})`, exports `getSocket()`. (Do not create a socket per component.)

### 3.3 Hooks
- `usePlanningQuery(key, fn, deps)`: `{data, meta, error, isLoading, refetch}`; aborts previous request on dep change; ignores results after unmount.
- `usePlanningCycle()` — rules in OVERVIEW §5.2. Exposes `isLocked = cycle.status==='LOCKED' || cycle.is_baseline`, `canStructEdit = !isLocked && cycle.status !== 'DRAFT'`.
- `usePlanningScope()` — calls `GET /me/scope` once (module-level cache, 5 min); until P5 ships returns `{is_admin: user.role==='admin', departments:[], schools:[]}` derived from `authService.getCurrentUser()`.
- `usePlanningJob({onDone,onError})` — OVERVIEW §5.3; the only place that touches `getSocket()`/polling.
- `useDebounced(value, ms=500)`.

### 3.4 Utils (all unit-tested)
- `describeError(err)` → `{title, description, status:'error'|'warning'}` mapping every code in OVERVIEW §5.1 (table-driven).
- `gridParams.js`: `buildGridParams({page,limit,sortField,sortDir,search,filters})` → flat query object; array filters joined by `,`; drops empty values. (Convention identical to `AnnexureStudent.buildFilters`.)
- `sectionIdPreview.js`: JS port of `resolveRule`/`buildSectionId` (Phase 1 §5.3) **for UI previews only** (Merge modal, rules tester). Test file iterates the **same** vectors — copy `section_id_vectors.json` to `__fixtures__/` (comment at top: "copy of server fixture; server is authoritative").
- `csvPaste.js`: `parsePasted(text, columns)` → splits lines by `\n`, cells by `\t` (Excel paste) or `,`; trims; returns `{rows, errors:[{line,message}]}`.

---

## 5. Task 4 — Shared planning UI kit (`components/planning/`)

| Component | Spec |
|---|---|
| `tokens.js` | `export { TOKENS, STAT_ACCENTS } from '../annexureStudentCourses/constants'`; plus `CYCLE_STATUS`, `SUBMISSION_STATUS`, `SOURCE_COLORS`, `SEVERITY_COLORS`, `FACULTY_TYPE_COLORS` per OVERVIEW §4 table (`{label, colorScheme, order}`) and `CYCLE_STEPS = ['DRAFT','DEMAND_READY','SECTIONED','FACULTY_ENTRY','UNDER_REVIEW','LOCKED']`. |
| `PageShell` | Props `{title, subtitle, actions, showCycleSwitcher=true, children}`. Renders the page skeleton of OVERVIEW §4 (Zone 1). `CycleSwitcher` sits left of `actions`. Handles the global banners: baseline/locked banner (yellow/green), engine-down banner (poll `engineHealth` every 30 s for admin pages only). |
| `CycleSwitcher` | Chakra `Menu`; button label `AY 2027-28` + `StatusChip`; items = cycles (baseline tagged); selecting calls `setCycleId`. |
| `StatusChip`, `SourceBadge` | `Badge` with `variant="subtle"`, mapping from `tokens.js`. `StatusChip` accepts `kind='cycle'|'submission'`. |
| `StatTile` | Visual clone of `StatBreakdownCard` without breakdown list: icon chip (accent soft bg), caption, primary value (`toLocaleString`), optional delta/sub-caption, loading skeleton. Props `{icon, accent, title, value, caption, isLoading, tone}`. |
| `EmptyState` | Icon + title + description + optional primary button. |
| `ConfirmDialog` | Chakra `AlertDialog`; props `{title, body, confirmLabel, tone='danger'|'primary', requireText?, onConfirm, isLoading}`; `requireText` forces typing a word (used for LOCK and hard-delete). |
| `JobProgress` | Inline: indeterminate/determinate `Progress` (colorScheme blue), job type label, elapsed seconds, failure `Alert` with `error`. |
| `FindingsList` | Props `{findings, groupBy='rule', onNavigate(finding)}`; groups by `rule`, header shows rule id + human title (map V001–V014 → titles from OVERVIEW §7) + count + severity chip; items show `message` + muted `hint` + "Open in grid" link button. Collapsible, ERRORs first, severity filter (All/ERROR/WARN). |
| `ColumnPicker` | Popover with checkbox list from a `columns` array `{key,label,defaultVisible,locked}`; persists to `localStorage[storageKey]`; "Reset" button. |
| `PlanningGuard` | `<PlanningGuard require="admin"|"planner">`: uses `usePlanningScope`; `admin` → `scope.is_admin`; `planner` → admin or any dept/school scope. Else `EmptyState` ("You don't have access to Planning. Ask an administrator to link your e-mail to your department (HOD) or school (Dean)."). Shows `Spinner` while loading. |
| `FilterBar` | Search input (300px, debounce) + `Filters` button with badge + clear-all + quick-filter chips row + right slot. Same markup as `AnnexureStudent` Zone 3. |
| `DataTable` | Wrapper around `TableVirtuoso` implementing the shimmer/skeleton/empty patterns from `StudentsTable.jsx`; props `{columns, rows, isLoading, rowKey, onRowContextMenu, stickyLeftCount, rowProps, renderCell, height}`; sticky header (`position:sticky; top:0; bg white; zIndex 1`), sticky-left cols via `position:sticky; left: <accumulated px>; bg: inherit; zIndex 1`. Sortable headers (click toggles ASC/DESC, shows `ChevronUp/Down`). Mobile (`< md`) falls back to a card list using `columns.filter(c=>c.mobile)`. |

`FilterDrawer`/`ActiveFilterChips` (existing, column-specific): **do not fork**. If they hard-code `FILTERABLE_COLUMNS`/`COLUMN_LABELS`, add optional props `columns` and `labels` with the current constants as defaults (backward compatible), and reuse them in `GridFilterDrawer`. If they already accept props, simply reuse.

---

## 6. Task 5 — **Planning Console** (`pages/planning/PlanningConsole.jsx`, admin)

Layout: `PageShell title="Planning Console" subtitle="Create a planning cycle, run demand & sectioning, then open it for faculty entry"`; action button **New Cycle** (`PlusIcon`, blue) → `CreateCycleModal`.

**Top: `LifecycleBar`** — a horizontal 6-step tracker (`Stepper` from Chakra ≥2.5; fallback custom flex) over `CYCLE_STEPS`, current step highlighted with its colour, completed steps checked. Under it: primary button **"Advance to {next}"** (from `cycle.allowed_transitions`, forward only) and a kebab menu with **"Move back to …"** (opens `ConfirmDialog` with a required reason `Textarea`, min 10 chars). Guard failures from the API (`409`) are shown in an `Alert` with the server message. `→ LOCKED` uses `ConfirmDialog requireText="LOCK"`.
If no cycle exists: `EmptyState` "No planning cycle yet" + New Cycle.

**Below: `Tabs` (lazy-mount panels)** — `Pipeline | Settings | Capacity Policies | Section ID Rules | Course Owners | Import`. Active tab in URL `?tab=`.

### 5.1 `CreateCycleModal`
Fields: Academic Year (text, placeholder `AY 2027-28`, pattern `^AY \d{4}-\d{2}$`), Annexure academic year (Select from `lookupService.academicYears()` = `/annexurestudentcourses/unique-academic-years`; default same as AY with `AY ` removed if no exact match — show helper text "Value used to read the course-allocation ledger"), Prior cycle (Select of existing cycles, optional), Default capacity (40), Min tail ratio (0.75), Strategy (radio), Workload credits/faculty (12). Submit → `cycleService.create`; `409 CYCLE_EXISTS` → inline field error. On success `setCycleId(new.id)` and toast.

### 5.2 Pipeline tab (`PipelineTab.jsx`) — vertical list of 5 cards, each with a numbered header, state chip (Not run / Running / Done / Needs attention), and **disabled-with-reason** buttons (Tooltip explains: e.g. "Run preflight first")
1. **`PreflightCard`** — button *Run preflight* → `pipelineService.preflight`. Render: blockers as red `Alert`s (each with a contextual link: `LEDGER_EMPTY`/`LEDGER_NO_SOURCE_TYPE` → button "Go to Course Allocation" → `/annexureStudent`; `NO_ANNEXURE_RULES` → `/annexure`); warnings as an orange `Accordion` (items list capped 50 with "show all"); `criteria_enabled` and ledger stats as `StatTile`s (Ledger rows, Annexure rows, Eligible batches); **eligible-batches table** (Batch, Year idx, Students, With major, Without major, Ledger students, Ledger rows) with a red cell when `without_major>0` or `ledger_students<with_major`. Result cached in component state; `ok` unlocks step 2.
2. **`DemandCard`** — *Run demand* (disabled unless last preflight `ok` and cycle status ∈ DRAFT/DEMAND_READY/SECTIONED) → `usePlanningJob` + `JobProgress`. On done: tiles (Inserted, Updated, Zero-demand), `by_batch` table, warnings accordion (`owner_unresolved` → button "Fix in Course Owners" switches to Owners tab with `unresolved=true`; `attribute_mixed`, `capacity_conflict`, `credits_nonnumeric` → informational lists).
3. **`CopyForwardCard`** — opens `CopyForwardModal`: radio Source [Prior cycle | Foundation Core Planning]; prior-cycle select (default `cycle.prior_cycle_id`); AY select for Foundation Core; Faculty select (`None | Regular only (default) | All`) with help text "Remarks are never copied"; optional Batches multi-select (`Menu` + checkboxes, from `/sections/unique?column=batch` on the source cycle or free text). Submit → job → result tiles (offerings created/updated, sections created, skipped) + **collisions** list + warnings (`COPIED_INACTIVE_FACULTY`).
4. **`SectioningCard`** — controls: Mode (`Fill missing sections only` | `Regenerate unlocked sections`), Scope (`All demand offerings` | `Selected batches` multi-select). Buttons: **Preview** (sync `previewSectioning`) then **Apply** (enabled only after a preview with the same inputs; changing inputs invalidates the preview). `SectioningPreviewTable` (virtualized, client-sorted): Batch · Semester · Course · Demand · Capacity (+ `SourceBadge` for `capacity_source`) · Sizes (chips collapsed: consecutive equal sizes `40×6`, `30×2`) · Section IDs (`first … last`, tooltip full list). Summary strip: offerings processed, sections created/updated/cancelled/deleted. Warnings list (`NO_SECTION_ID_RULE` highlighted red with link "Section ID Rules tab"). **Apply** → `ConfirmDialog` ("This will create N, update M, cancel K sections. Locked and manual sections are preserved.") → `generateSections` job → on done refetch cycle and toast with "Open Planning Grid".
   `ENGINE_DOWN` → red Alert with retry; never hide the Apply button, just disable.
5. **`ValidateCard`** — *Run validation* → `FindingsList` (counts chips ERROR/WARN). `onNavigate(finding)` → `navigate('/planning/grid?cycle=…&offering=<offering_id>')` (uses micro-change #1). Shows "Ready for faculty entry" green state when no `V011`/`V012` ERRORs; the LifecycleBar's *Advance* button reflects the same condition.

### 5.3 `SettingsTab`
React-state form (Chakra `FormControl`, two-column `SimpleGrid`), dirty tracking, sticky footer "Save changes / Discard". Fields → `PATCH /cycles/:id` whitelist: `default_capacity` (NumberInput 1–1000), `min_tail_ratio` (Slider 0.10–1.00 step 0.05 + numeric), `sectioning_strategy` (radio cards with one-line explanations: *Fill then rebalance — full sections of the capacity, small tail merged smartly (300 @ 40 → 40×6 + 30 + 30)*; *Even — equal sizes*), `workload_credits_per_faculty`, `annexure_academic_year`, and `config.*`: `single_section_suffix` (`NONE` "UGSEM3" | `A` "UGSEM3A"), `allow_tbd_on_submit` (Switch), `demand_years` (checkbox 1..4), `strength_filter.active_values` (TagInput = Chakra `Tag` + `Input` Enter-to-add), `attribute_mixed_rule` (disabled, shows `CORE_WINS`), `sufficiency_rule` (Select). Banner when the cycle already has sections: "Changing these affects the **next** sectioning run only". Disabled with explanation when `isLocked`.

### 5.4 `PoliciesTab` (capacity overrides — the "adjustable capacity" feature)
- Explainer card with the **precedence ladder** (6 numbered chips: Section override › Batch+Course › Course › Area › Annexure › Cycle default (40)).
- Editable table (state array, **replace-all PUT**): `Batch` (Select, options from `gridService.unique(...,'batch')`, blank allowed), `Course code` (Input with async suggestions from `listOffering({q})`, uppercase), `Area` (Select from `lookupService.areas()`, blank allowed), `Capacity` (NumberInput 1–1000), `Min tail ratio` (optional), `Notes`, row delete. Validation: ≥1 scope key, capacity required, duplicate scope rows flagged (same normalised triple). **Add row**, **Paste from Excel** (textarea → `csvPaste.parsePasted(text,['batch','course_code','area','capacity'])` with error list).
- Footer: Save (PUT) → toast "Saved. Re-run sectioning to apply" with button → Pipeline tab. Unsaved-changes guard (`beforeunload` + route-leave prompt via `window.confirm`).

### 5.5 `SectionIdRulesTab`
Table of rules ordered by `priority` (global, not per-cycle) with ▲▼ buttons to reorder (re-number priorities 10,20,30…), inline editors for `batch_regex`, `unit_regex`, `program_prefix`, `unit_token`, `number_mode` (Select) + `fixed_number` (enabled only if FIXED), `enabled` switch, `notes`. Regex fields validate on blur with `try { new RegExp(v) }` (red helper text). **Tester card** (bottom): inputs Batch, Semester, Letters, Total sections → shows resulting ID via `sectionIdPreview` and *which rule matched* (highlight row). Footer Save → `putRules`; `400 RULE_REGEX_INVALID` maps to the offending row. Link: "Section letters (A, B, C…) are managed in Academic Cluster → Section Codes" → `/academic-cluster`.

### 5.6 `OwnersTab`
Server-paginated table over `listOwners({page,limit,q,department,unresolved})`: Course code · Area · Department · School · Source · status icon (✔ resolved / ⚠ unresolved). Toolbar: search, Department filter, **Unresolved only** toggle (micro-change #2), **Paste from Excel** (`course_code, area, department, school`) → `bulkOwners`. Inline edit: clicking Department opens a `Select` (from `lookupService.departments()`); picking a department auto-fills School from `department.school_id`; Area `Select` filtered by that department's areas. Save per row (`putOwner`) with optimistic revert. Response `warnings[]` shown as toast list. Header tile: "Unresolved: N" (red if >0) — N must be 0 before FACULTY_ENTRY.

### 5.7 `ImportTab`
Drag-and-drop zone (`input type=file accept=.xlsx`, 10 MB limit, client check) → shows file name/size; fields `Academic year` (default current cycle label + " (XLSX BASELINE)" suffix hint), `Annexure academic year`, **Switch "Import as baseline (locked, read-only golden copy)"** (on by default). Submit → `importXlsx` (multipart) → job → result table (`rows_read`, `offerings`, `sections`, `rows_without_section_id`, `blank_capacity`, `unresolved_owner`, `unlinked_faculty_distinct`) and a button "Open Parity report" (→ `/planning/reports?tab=parity&cycle=<id>`, live in P9). Warning text: "Never import a baseline into a real cycle's academic year".

---

## 7. Task 6 — **Planning Grid** (`pages/planning/PlanningGrid.jsx`, admin)

`PageShell title="Planning Grid" subtitle="Every section of the cycle, in the same shape as the Excel plan"`. URL state: `?cycle=&view=sections|offerings&q=&batch=&…&offering=&page=`.

**Zone 2 — `GridStats`** (5 `StatTile`s from `meta.totals` of the *filtered* query, re-fetched when filters change):
Sections · Credits (Σ per section row — same maths as the Excel Summary) · Demand vs Capacity (offerings view: `capacity/demand`, red if below) · Primary = TBD · Primary missing. Tile accent colours from `STAT_ACCENTS`.

**Zone 3 — Toolbar (`GridToolbar` + `FilterBar`)**: view toggle (`ButtonGroup isAttached`: Sections | Offerings), search, Filters (`GridFilterDrawer`), `ColumnPicker` (sections view), page-size select (100/200/500), **Select** toggle (multi-select mode), **Export** button rendered **disabled with tooltip "Available in Reports & Export"** (P9 links it). Quick chips: `Under capacity` (offerings: `under_capacity=true`) · `Needs re-section` (`flag=needs_resection`) · `Owner unresolved` · `No section ID` (sections: custom — see below) · `Locked` · `Merged` · `Has remark`.
> "No section ID" has no API filter; implement as `section_id=` **empty-prefix**? Not supported. Instead sort/filter client-side is forbidden. **Therefore backend micro-change #1 also adds `section_id_missing=true` (`sec.section_id IS NULL`)** to `gridQueryBuilder` — include it in the same 3-line change + test.

### 6.1 Sections view (`SectionsTable.jsx` + `columns.js`)
`columns.js` exports the registry used by P8 (**contract — do not rename keys**):
```js
export const SECTION_COLUMNS = [
 { key:'batch', label:'Batch', width:150, sticky:true, sortable:true, defaultVisible:true, locked:true },
 { key:'semester', label:'Semester', width:90, sortable:'semester_no' },
 { key:'course_code', label:'Course Code', width:110, sticky:true, sortable:true, locked:true },
 { key:'course_title', label:'Course Title', width:280, sortable:true },
 { key:'credits', label:'Credits', width:70, align:'right', sortable:true },
 { key:'section_id', label:'Section ID', width:130, sortable:true },
 { key:'capacity', label:'Capacity', width:90, align:'right', sortable:true },
 { key:'enrolled', label:'Enrolled', width:80, align:'right', defaultVisible:false },
 { key:'major', label:'Major', width:100 }, { key:'minor', label:'Minor', width:100 },
 { key:'area', label:'Area', width:170 }, { key:'department', label:'Department', width:190, sortable:true }, { key:'school', label:'School', width:220, defaultVisible:false },
 { key:'pf_type', label:'PF Regular/Visiting', width:120 },
 { key:'pf_name', label:'Primary Faculty', width:200, sortable:true },
 { key:'pf_credits', label:'PF Credits', width:90, align:'right' },
 { key:'sf_name', label:'Secondary Faculty', width:200, defaultVisible:false },
 { key:'sf_type', label:'SF Regular/Visiting', width:120, defaultVisible:false },
 { key:'sf_credits', label:'SF Credits', width:90, align:'right', defaultVisible:false },
 { key:'remark', label:'Remark', width:220 },
 { key:'source', label:'Source', width:100 },
 { key:'_actions', label:'', width:48, locked:true },
];
export const CELL_RENDERERS = {};     // P8 registers 'pf_name','pf_type','pf_credits','sf_*','remark' editors here (see §6.4)
```
Default cell renderer rules: `section_id` → mono font, `Tooltip` with letters/merged; merged → `Badge "MERGED"`; `NULL` → red "— no ID —"; `capacity` → plain number with `title` showing `Enrolled`; `credits_ok===false` → red outline on PF/SF credits cells + tooltip; `pf_name==='TBD'` → red outline `Tag`; `source` → `SourceBadge`; `locked` → `LockClosedIcon` (blue-grey) beside Section ID; `status==='CANCELLED'` → whole row 50% opacity with strikethrough `Section ID`.
Data is **owned by the page, not the table**: `SectionsTable` is a controlled/presentational component (`rows, isLoading, sort, onSortChange, selection, onSelectionChange`). Pages fetch with the shared hook `useSectionsQuery(cycleId, params)` → `{rows, meta, isLoading, error, refetch, patchRow(pk, row), removeRow(pk)}` (wraps `gridService.listSections`; `patchRow` replaces one row in local state so inline edits don't refetch the page). Sort fields map via the column's `sortable` string (`'semester_no'`). Selection column appears in multi-select mode. Row `onContextMenu` and `⋯` button open `RowActionsMenu` (existing `ContextMenu.jsx` pattern; items below). Row `onDoubleClick` → `SectionEditModal`.

`RowActionsMenu` items (each disabled with reason if `!canStructEdit`): *Edit capacity / ID…* · *Re-split offering…* · *Add section to offering…* · *Merge…* (enters multi-select with this row pre-selected) · *Unmerge* (only if `is_merged`) · *Lock / Unlock* · *Cancel section* (ConfirmDialog) · *Hard delete* (only if `source==='MANUAL' && enrolled===0`, `requireText="DELETE"`) · *View history* · *Open offering*.

### 6.2 Offerings view (`OfferingsTable.jsx`)
Columns: Batch · Semester · Course (code + title) · Credits · Department · **Demand** (tooltip: Major / Secondary major / Minor split) · Sections · Capacity total · **Gap** (`capacity_total − demand`; red ≤ −1 with `ExclamationTriangleIcon`, green ≥ 0) · Resolved capacity + `SourceBadge`-style chip (`CYCLE_DEFAULT`, `POLICY_*`, `ANNEXURE`) · Source · Flags (icons with tooltips: needs_resection ↻, no_demand ∅, owner_unresolved ⚠, capacity_conflict ≠, attribute_mixed ⇄) · actions. Expandable row (chevron): loads `getOffering(id)` → mini-table of its sections + text "Engine suggests: 40×6 + 30×2 → UGSEM3A…H" from `preview_sizes`. Actions: *Re-split…*, *Add section…*, *Edit offering…* (`OfferingEditModal`), *Cancel/Reactivate offering*, *Re-letter…* (`reletter` preview → confirm list `old → new`).

### 6.3 Modals (all: Chakra `Modal`, `size="lg"`, footer Cancel + primary; all handle `STALE`, `CYCLE_LOCKED`, `ENGINE_DOWN` via `describeError`)
- **`SectionEditModal`** — fields: Capacity (NumberInput 1–1000), Section ID (uppercase Input, ≤40, "Leave empty to clear"), Major/Minor attribute (Select: Core, Elective, Foundation Core, Capstone, `-`; "Inherit" = null), Remark (Textarea 500), Locked (Switch; helper "Locked sections are never overwritten by the engine"), *Keep unlocked after save* checkbox (sends `keep_unlocked:true`). Note under capacity/ID/attributes: "Editing these marks the section as manual and locks it." Sends `expected_updated_at`. Shows `warnings` (e.g. `UNDER_CAPACITY`) after save as a toast.
- **`ResplitModal`** — the adjustable-capacity UX. Inputs: Capacity (default current `capacity_resolved`), Min tail ratio (optional), Switch *Remember as course policy* (default on; explanatory text: "Saved as batch+course policy → used by future runs"). **Live preview** (debounced 400 ms) calls `resplit(id,{capacity,min_tail_ratio,preview:true})` and renders: size chips, ID chips, "Preserved (locked/manual)" list, counters *create/update/cancel*. Primary **Apply split** → `resplit(..., preview:false)`; toast "Re-split done — 8 sections". Shows demand/remaining numbers at top (`Demand 300 · preserved 0 · to place 300`).
- **`AddSectionModal`** — Capacity (required), Letters (optional, uppercase, validates `^[A-Z]+$`), notice computed from the offering: "This offering currently has one section with a bare ID (UGSEM3). It will be renamed UGSEM3A."
- **`MergeModal`** — shows selected sections table (must share an offering; otherwise error text "Merge is only possible within one offering"), Capacity (default Σ), result ID preview via `sectionIdPreview` (labelled "preview"), faculty conflict handling: if ≥2 selected sections carry different faculty → radio *Keep faculty of section X* / *Drop faculty*. Sends `merge`; `409 MERGE_FACULTY_CONFLICT` re-opens with the list.
- **`UnmergeConfirm`** — text: "Splits into N sections with capacity split evenly; original per-section capacities are not restored (history keeps them)". 
- **`OfferingEditModal`** — Department (Select; sets School), Area (Select filtered by department), Major/Minor attribute, Credits (NumberInput 0.5 step, 0.5–12; if changed show warning "Faculty credit splits may need review"), Course-level capacity (NumberInput → triggers "needs re-section" notice), Status switch.
- **`HistoryDrawer`** — right `Drawer` (size md): timeline of audit rows: action badge, user, `format(date,'dd MMM yyyy HH:mm')` (`date-fns`), and a **diff table** (`key | before → after`, only changed keys; JSON values stringified, long text truncated with tooltip).
- **`BulkBar`** — sticky bottom bar when ≥1 selected: *Lock*, *Unlock*, *Set capacity…* (inline NumberInput popover), *Merge…*, *Clear*; calls `bulkUpdate`; shows `{updated, skipped[]}` summary toast.

### 6.4 Extension contract for Phase 8 (so P8 never edits P7 files)
`SectionsTable` accepts props: `{ rows, isLoading, sort, onSortChange, selection, onSelectionChange, mode: 'ADMIN'|'FACULTY', visibleColumnKeys?, columnsOverride?, cellRenderers?, rowActions?, onRowClick?, disabledReason?(row) → string|null, ctx? }` and merges `{...CELL_RENDERERS, ...cellRenderers}`.
**Cell renderer signature (frozen):** `({ row, column, value, disabled, disabledReason, patchRow, refetch, ctx }) => ReactNode`. `ctx` is an opaque object passed through from the page (P8 puts `{cycle, scope, department, feedbackMap}` in it). `rowActions` is `(row) => [{key,label,icon?,onClick,isDisabled?,tone?}]`. `disabledReason(row)` returns a human string (shown as lock tooltip) or `null` when editable. In `mode==='FACULTY'` the structural `RowActionsMenu` items are hidden and only `rowActions` (from P8) show; the same `GridFilterDrawer`/`FilterBar`/`DataTable` are reused. `PlanningGrid.jsx` itself always passes `mode="ADMIN"`.

---

## 8. Task 7 — Tests, mocks, QA

**Install:** `npm i -D vitest @testing-library/react @testing-library/jest-dom jsdom`; `vite.config.js` → `test:{environment:'jsdom',globals:true,setupFiles:'./src/test/setup.js'}`; scripts `"test":"vitest run"`.
**Unit:** `navUtils` · `describeError` (every code) · `gridParams` · `csvPaste` · `sectionIdPreview` (all shared vectors incl. `UGLE2027/BDES2027 Term-4 → UGTERM4B`, null cases) · `columns` registry has unique keys.
**Component:** `StatusChip`, `PlanningGuard` (admin vs not), `FindingsList` grouping/order, `ConfirmDialog requireText`, `SectioningPreviewTable` collapses `[40,40,40,40,40,40,30,30]` → `40×6, 30×2`.
**Mocks:** fixtures for `cycle (SECTIONED)`, `offerings (3 rows incl. gap<0)`, `sections (6 rows incl. merged, TBD, null ID, locked)`, `preflight (1 blocker variant)`, `preview (8 sections)`, `findings (V002, V011)`, `owners (2 unresolved)`.

### Manual QA (paste into PR)
1. Sidebar: order is Dashboard → Academic Planning → Academic Audit → Planning References → Academic Master…; clicking *Academic Planning* as admin lands on **Planning Console**; as a `Faculty`-role user lands on **Faculty Assignment**.
2. Horizontal pills: Academic Planning shows 6 pills in pipeline order; Planning References shows 4; Negative Prerequisites appears under Academic Audit; deep link `/planning/grid?cycle=3&view=offerings` keeps the pill highlighted.
3. Create cycle → Preflight (blocker case & ok case) → Demand → Copy-forward → Sectioning preview/apply → Validate → Advance to FACULTY_ENTRY. Job progress updates via socket **and** via polling when the socket is blocked (devtools offline→online).
4. Capacity: set policy (batch+course 25) → Preview shows `25×12` for 300; Re-split modal does the same; change one section's capacity → it locks → rerun *Regenerate unlocked* → untouched.
5. Merge A–D → `…ABCD` preview matches server result; Unmerge splits evenly; History drawer shows the diff.
6. Locked/baseline cycle: all edit controls disabled with tooltip; banner visible.
7. 1,799-row baseline cycle: scrolling stays smooth (virtualised), column picker persists after reload, `Credits` stat equals 4,537 unfiltered.
8. Stop the Rust service: preview/apply show the ENGINE_DOWN alert; everything else works.
9. 1366×768 and 390 px phone (read-only card layout).

## 9. Acceptance checklist
- [ ] Task 1 merged alone; no existing page lost its horizontal bar; no URL changed.
- [ ] Console covers every P1–P3 endpoint in OVERVIEW §6; Grid covers every P4 endpoint.
- [ ] Both backend micro-changes (offering_id + section_id_missing filters; owners `unresolved`) shipped with tests.
- [ ] `SECTION_COLUMNS` / `CELL_RENDERERS` / `SectionsTable` props exactly as in §6.1/§6.4 (P8 depends on them).
- [ ] Mock mode renders all pages with no backend.
- [ ] DoD list in `00_UI_OVERVIEW.md` §7 satisfied.
