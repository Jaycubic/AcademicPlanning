# UI OVERVIEW — Planning Engine Front-End (Phases 5–9)

> Companion to `00_OVERVIEW.md`. Phases 1–4 (backend foundation, demand, Rust sectioning, grid API) are **done**. This file defines everything the UI phases share. **Read it before P7/P8/P9.** Frontend root = the `Code/` project (`src/`), Vite + React 18 + **Chakra UI v2** + Heroicons v2 + react-router v6 + axios + socket.io-client.

---

## 1. Phase map after Phases 1–4

| Phase | Doc | What | Owner (recommended) |
|---|---|---|---|
| P5 | `PHASE_5_ACCESS_AND_WORKFLOW.md` | **Backend**: Dean/HOD scope resolver, permission gate, submit/return/approve, notifications | B |
| P6 | `PHASE_6_FACULTY_AND_FEEDBACK.md` | **Backend**: faculty search, feedback index & summaries, assignment endpoints, aliases | B |
| **P7** | `PHASE_7_UI_SHELL_AND_ADMIN_CONSOLE.md` | **UI**: new sidebar/tab structure, routes, shared planning UI kit, **Planning Console**, **Planning Grid (admin)** | C |
| **P8** | `PHASE_8_UI_DEAN_HOD_WORKSPACE.md` | **UI**: Faculty Assignment workspace (HOD), Review queue (Dean), feedback chips/drawer, alias fixer | C |
| **P9** | `PHASE_9_REPORTS_EXPORT_TIMETABLE.md` | **API (Part A)** + **UI (Part B)**: Summary, Unique Course, Faculty Sufficiency, Faculty List, Excel export, Parity, Timetable feed | A (Part A) + C (Part B) |

Member A finished P1–P3 and is free → takes **P9 Part A** (pure SQL/exceljs, no UI). Member B = P5 → P6. Member C = P7 → P8 → P9 Part B.
**Unblocking rule:** C can start P7 immediately (needs only P1–P4). P8 needs P5+P6 *contracts* (§6 below + each backend doc) — C codes against them with mock fixtures while B finishes.

---

## 2. Navigation redesign (the sidebar problem you described)

### 2.1 How the current system works (read, don't guess)
- `src/constants/navigation.js` → `NAVIGATION_DATA` (flat items + `type:'group'` with `children`).
- `Sidebar.jsx` shows **one icon per group**; clicking a group navigates to its **first child the user's role can access** (`targetHref`).
- `ContextualNavBar.jsx` is the **horizontal pill bar** under the header; it renders the **children of the group that contains the current URL**. That is exactly the "horizontal" behaviour you asked for — we reuse it, we do not build a new bar.
- `Layout.jsx` hides the big `Header` when a contextual bar is showing.
- ⚠ All three compare `location.pathname === child.href` **exactly**. Any nested/detail URL (e.g. `/planning/grid/…`) would lose the bar and the highlight. **P7 Task 1 fixes this once, centrally.**
- ⚠ `ContextualNavBar` uses `find()` → a page can belong to **only one** group. Cross-listing a page in two groups is not supported; each page has exactly one home (decision in 2.3).

### 2.2 New sidebar order & content (target)
```
Dashboard
My Profile / My Payments                 (Visiting Faculty only — unchanged)
Academic Planning        ← pipeline order, left → right in the horizontal bar
   1 Course Allocation        /annexureStudent      (existing page, moved here as step 1)
   2 Planning Console         /planning/console     (admin)           NEW
   3 Planning Grid            /planning/grid        (admin)           NEW
   4 Faculty Assignment       /planning/workspace   (admin, HOD, Dean) NEW
   5 Dean Review              /planning/review      (admin, Dean)     NEW
   6 Reports & Export         /planning/reports     (admin, Dean, HOD) NEW
Academic Audit                                       (unchanged, + Negative Prerequisites moved in, see 2.3)
Planning References      ← NEW group: "source data the plan is computed from" (low-traffic)
   Annexure Records           /annexure
   Major & Minor Records      /majorminor
   Foundation Core Records    /foundation-core-planning
   Course Area Master         /coursearea-master     (moved from Academic Master)
Academic Master                                      (Student Master, Academic Cluster [Schools/Depts/Areas/HODs/Section Codes], Specialization Prerequisites)
Faculty Admin · Course Feedback · Sports Admin · Miscellaneous · Users · Settings   (unchanged)
```
Rationale: the old group started with *Major & Minor → Annexure*, i.e. inputs before the work. The new group reads as the workflow (allocate → plan → grid → assign → review → report), and inputs live in their own quiet group *after* Audit.

### 2.3 Decisions you asked about
- **Negative Prerequisites** → move to **Academic Audit** (it is an audit rule input; matches how you described it). It keeps exactly one home (limitation in 2.1). If you later want it *also* under Planning References, add `crossListedIn: ['Planning References']` support in P7 Task 1.4 (documented there as optional, **not** built now).
- **Course Area Master** moves to Planning References (it is a reference table the plan depends on). `Specialization Prerequisites` stays in Academic Master (audit-related).
- **Section Codes** (letters table) stays inside `SDAHManager` ("Academic Cluster Records", tab 5) — P7's console deep-links to it (`/academic-cluster?tab=sectionCode`) instead of duplicating it.
- Old URLs **do not change** (`/annexure`, `/majorminor`, …) so bookmarks and the existing `App.jsx` routes keep working. Only the *grouping* changes.

### 2.4 Role strategy (important — roles ≠ Dean/HOD)
Existing JWT roles are `admin`, `Faculty`, `user`, `AdminLite`, … **There is no Dean or HOD role** (OVERVIEW Q6): Dean/HOD identity is derived server-side from e-mail (`School.email_id` / `Hod.email`, see P5). Therefore:
1. `navigation.js` `roles:[…]` for the new items is **permissive** (`['admin','Faculty','user','AdminLite']` for workspace/review/reports); this only controls *visibility of the pill*.
2. The **real gate** is `GET /api/planning/me/scope` (P5) consumed by `usePlanningScope()` and enforced again by the API. Pages render a friendly "You are not assigned as a Dean/HOD for any department" state when the scope is empty — never a blank page or a 403 toast loop.
3. Console and Grid are **admin-only** (`roles:['admin']` and `<PlanningGuard require="admin">`).

---

## 3. Where code goes (all UI phases)

```
src/
  constants/navigation.js                         EDIT (P7 T1)
  constants/navUtils.js                           NEW  (P7 T1)  isChildActive / findActiveGroup
  components/layout/{Sidebar,ContextualNavBar,Layout}.jsx   EDIT (P7 T1, tiny)
  App.jsx                                         EDIT (P7 T2: lazy imports + routes block, ONE marked block)
  services/planning/                              NEW  one file per backend domain
      http.js  cycleService.js  pipelineService.js  gridService.js
      workflowService.js (P8)  facultyService.js (P8)  reportService.js (P9)  jobService.js
  hooks/planning/
      usePlanningCycle.js  usePlanningScope.js  usePlanningJob.js  useDebounced.js  usePlanningQuery.js
  components/planning/
      tokens.js  StatusChip.jsx  StatTile.jsx  PageShell.jsx  CycleSwitcher.jsx  PlanningGuard.jsx
      EmptyState.jsx  ConfirmDialog.jsx  JobProgress.jsx  FindingsList.jsx  ColumnPicker.jsx
      grid/ …(P7)   console/ …(P7)   workspace/ …(P8)   review/ …(P8)   reports/ …(P9)
  pages/planning/
      PlanningConsole.jsx  PlanningGrid.jsx  FacultyAssignment.jsx  DeanReview.jsx  ReportsExport.jsx
```
**Ownership firewall:** P7 creates every shared file in the first 3 days and merges; P8/P9 only add files under their own subfolders (`workspace/`, `review/`, `reports/`) and their own service files. `App.jsx` and `navigation.js` are edited **only in P7** (P7 pre-registers all five routes with placeholder pages so P8/P9 never touch them).

---

## 4. Visual language (copy the existing app — do not invent)

The app already has two coexisting styles; the planning UI follows the **dashboard style** used by `AnnexureStudent.jsx` and its `components/annexureStudentCourses/*` (the newest, cleanest code):

- **Import the tokens, don't redefine:** `import { TOKENS, STAT_ACCENTS } from '../annexureStudentCourses/constants'`.
  `pageBg #F1F5F9` · `cardBorder #E2E8F0` · `borderStrong #CBD5E1` · `titleColor #0F172A` · `textMuted #64748B` · `textFaint #94A3B8` · `gradientBg linear-gradient(135deg,#1e3a8a,#3b82f6)` · `hoverBg #F8FAFC`.
- Brand/nav gradient (sidebar, active pill): `linear-gradient(135deg,#1E3C72 0%,#2563eb 100%)`. Theme colour scale `vrv` (`#304945`) is for `PageHeader`'s primary button only; **primary buttons in dashboards use `colorScheme="blue"`** (as `AnnexureStudent`).
- Page skeleton (copy exactly): `<Box p={[2,4,6]} pt={[1,2,3]} bg={TOKENS.pageBg} minH="100vh">` → **Zone 1** title row (`fontSize 22px, fontWeight 800, letterSpacing -0.01em`, subtitle 13px `textMuted`, action buttons right) → **Zone 2** stats strip (`SimpleGrid columns {base:1,sm:2,lg:5} spacing 3`, card = `StatBreakdownCard` look) → **Zone 3** `Card variant="outline" bg="white" borderColor={TOKENS.cardBorder}` toolbar + table.
- Search box 300px with `MagnifyingGlassIcon`, debounce 500 ms, spinner while debouncing; `Filters` button with blue count `Badge`; `ActiveFilterChips`; pagination as `ButtonGroup isAttached` "Page x of y". (Reuse `ActiveFilterChips.jsx`, `FilterDrawer.jsx` patterns; they are parameterised by column list — P7 generalises them via props, see P7 T4.)
- Heroicons v2 **outline**, sizes `h-4 w-4` (buttons) / `h-5 w-5` (inputs). Toasts: Chakra `useToast`, `duration 4000`, `status` error/success.
- **Right-click context menu** for row actions (existing `ContextMenu.jsx`) **plus** a visible `⋯` row-action button (touch / discoverability).
- Tables: Chakra `Table` inside `react-virtuoso` `TableVirtuoso` for >100 rows (see `StudentsTable.jsx`). ⚠ **`react-virtuoso` is imported there but is not present in `package.json`/lockfiles of the zip** — before starting run `npm ls react-virtuoso`; if missing `npm i react-virtuoso`.
- Skeleton + shimmer for loading (copy `Shimmer`/`SkeletonRow` from `StudentsTable.jsx`); empty states with icon + one-line guidance + primary action.
- Status colours (single mapping in `components/planning/tokens.js`):

| Status | Colour scheme | Used for |
|---|---|---|
| DRAFT | gray | cycle |
| DEMAND_READY | cyan | cycle |
| SECTIONED | blue | cycle |
| FACULTY_ENTRY | orange | cycle |
| UNDER_REVIEW | purple | cycle |
| LOCKED | green | cycle |
| OPEN | gray · SUBMITTED blue · RETURNED red · APPROVED green | submission |
| ENGINE | gray · MANUAL purple · COPY_FORWARD teal · XLSX yellow | source badge |
| ERROR red · WARN orange · OK green | | findings |

- Faculty type chips: Regular = green, Visiting = orange, Adjunct = purple, Academic Specialist = blue, **TBD = red outline**, **New = blue "NEW" pill**.
- Credit mismatch (V005) = red cell border + tooltip "PF 2 + SF 0 ≠ 3".
- Accessibility: every icon-only button has `aria-label`; all modals trap focus (Chakra default); keyboard: grid cells reachable by Tab; `Esc` closes drawers.
- Responsive: ≥ `md` desktop table; `< md` card list (follow `StudentsTable` `displayMode`). The Dean/HOD workspace must be **usable on a laptop at 1366×768** (the Excel they replace is used there) — verify.

---

## 5. Shared client conventions

### 5.1 HTTP layer — `services/planning/http.js`
```js
// one axios instance + device-id header (same logic as annexureStudentCoursesService.getDeviceId)
export async function api(method, url, { params, data, signal } = {}) → returns response.data (the envelope)
// unwraps: success → {data, meta}; failure → throws PlanningApiError { status, code, message, details, data }
```
- Base `'/api/planning'`; always `withCredentials:true` and `headers['x-device-id']` from `localStorage.deviceId` (FingerprintJS fallback — copy from `foundationCorePlanningService.getDeviceId`).
- **Error codes the UI must handle explicitly:** `STALE` (409 → refetch row, show "Updated by someone else — your change was not saved", offer *Reload*), `CYCLE_LOCKED`/`CYCLE_STATE` (409 → toast + disable edits), `FORBIDDEN`, `ENGINE_DOWN` (502 → red banner "Sectioning engine offline"), `SUBMIT_BLOCKED` (422 → open findings), `PREFLIGHT_FAILED`, `DUPLICATE_SECTION_ID`, `MERGE_*`, `VALIDATION`. A single `describeError(err)` util returns `{title, description, severity}` for toasts.
- Old (non-planning) endpoints used by P7/P8 (`/api/department`, `/api/school`, `/api/area`, `/api/hod`, `/api/faculty`) return **raw arrays/objects, not the envelope** — wrap them in `services/planning/lookupService.js` and normalise.

### 5.2 Cycle selection — `usePlanningCycle()`
Source of truth = URL query `?cycle=<id>`; fallback `localStorage['planning.cycleId']`; fallback latest cycle where `is_baseline=false`. Returns `{cycle, cycles, setCycleId, refresh, isLocked, canEdit(action)}`. `CycleSwitcher` (a `Menu` in the page header: shows `AY 2027-28` + status chip; baseline cycles carry a yellow "BASELINE" tag and are **read-only everywhere**).

### 5.3 Jobs — `usePlanningJob()`
```js
const { start, state, progress, result, error, isRunning } = usePlanningJob({ onDone })
start(() => pipelineService.runDemand(cycleId))   // expects 202 {data:{jobId}}
```
Primary signal: socket.io `planning:job` `{jobId,type,state,progress,result,error}` (create the socket once, in a module singleton `services/planning/socket.js`, **same options as `AnnexureStudent`**: `io({ path:'/socket.io', transports:['websocket'] })`). Fallback: poll `GET /jobs/:jobId` every 3 s (stop at completed/failed). Always clean up listeners/intervals on unmount.

### 5.4 Data fetching rules
- No new libs. A tiny `usePlanningQuery(key, fn, deps)` hook (`{data, error, isLoading, refetch}`, aborts stale requests with `AbortController`) is created in P7 and reused.
- Server-driven pagination/sort/filter for grids (never load 1,800+ rows to filter client-side). Debounce 500 ms. Reset page to 1 on filter change (as `AnnexureStudent`).
- Optimistic UI **only** for single-cell faculty edits (P8), always reverting on error; everything structural is request→refetch.

### 5.5 Testing (minimum for every UI phase)
No test runner exists in `package.json`. P7 adds **Vitest + @testing-library/react + jsdom** as devDependencies (`"test": "vitest run"`) and the config in `vite.config.js` `test:{environment:'jsdom',globals:true}`. Required: unit tests for pure utils (`navUtils`, `describeError`, `buildGridParams`, credit-split helpers), render tests for `StatusChip`, `FindingsList`, `PlanningGuard`. Manual QA checklist at the end of each phase doc is mandatory in the PR description.

---

## 6. Backend contracts the UI depends on (frozen — details in P5/P6/P9 docs)

| Need | Endpoint (all `/api/planning`, envelope `{data,meta}`) | From |
|---|---|---|
| Who am I | `GET /me/scope` | P5 |
| Cycles & config | `GET/POST /cycles`, `GET/PATCH /cycles/:id`, `POST /cycles/:id/transition`, `GET/PUT /cycles/:id/policies`, `GET/PUT /section-id-rules`, `GET /course-owners`, `PUT /course-owners/:code`, `POST /course-owners/bulk` | P1 ✅ |
| Pipeline | `POST /cycles/:id/demand/preflight` (sync) · `…/demand/run` · `…/copy-forward/run` · `POST /import/xlsx` · `GET /jobs/:id` | P2 ✅ |
| Engine | `POST /cycles/:id/sections/preview` (sync, dry-run) · `…/sections/generate` (job) · `POST /cycles/:id/validate` · `GET /engine/health` | P3 ✅ |
| Grid read | `GET /cycles/:id/offerings` · `GET /cycles/:id/sections` · `GET /cycles/:id/sections/unique?column=` · `GET /offerings/:id` · `GET /sections/:pk/history` | P4 ✅ |
| Grid write | `PATCH /sections/:pk` · `PATCH /offerings/:id` · `POST /offerings/:id/resplit` · `POST /offerings/:id/sections` · `DELETE /sections/:pk` · `POST /sections/merge` · `POST /sections/:pk/unmerge` · `POST /offerings/:id/reletter` · `POST /sections/bulk-update` | P4 ✅ |
| Workflow | `GET /cycles/:id/submissions` · `POST …/submissions/:deptId/{submit,return,approve}` · `GET …/submissions/:deptId/findings` | P5 |
| Faculty | `GET /faculty/search` · `GET /faculty/:id/feedback-summary` · `GET /faculty/:id/load` · `PUT /sections/:pk/faculty` · `POST /sections/bulk-assign` · `GET /faculty/unlinked` · `POST /faculty/aliases` | P6 |
| Reports | `GET /cycles/:id/summary/{school,department,unique-courses,faculty-sufficiency,faculty-list,faculty-load}` · `POST /cycles/:id/export` (job) · `GET /exports/:fileId` · `GET /cycles/:id/parity` · `GET /cycles/:id/timetable-feed` | P9-A |

Grid row shape (P4 §2.2) is the **lingua franca**: UI types it once in `services/planning/types.js` as JSDoc typedefs (`SectionRow`, `OfferingRow`, `Finding`, `Scope`, `Cycle`) — copy from the backend docs verbatim.

---

## 7. Definition of Done (every UI phase)
- [ ] `npm run build` and `npm run lint` pass; no new ESLint warnings in touched files.
- [ ] No inline hard-coded colours outside `tokens.js`/`TOKENS`.
- [ ] Every list has loading, empty, and error states; every mutation has success + error toast.
- [ ] All table filters are server-side; network tab shows ≤ 1 request per interaction after debounce.
- [ ] Keyboard + screen-reader labels on icon buttons; works at 1366×768 and on a 390 px phone for read-only views.
- [ ] Mock-mode (`?mock=1` or `VITE_PLANNING_MOCK=true`) renders every page from JSON fixtures in `src/services/planning/__fixtures__/` so UI can be built/demoed before the backend phase lands.
- [ ] PR lists changed files vs. the phase doc; no edits outside the phase's Owns/Edits lists.
