# PHASE 8 — UI: Faculty Assignment Workspace (HOD) & Dean Review

**Owner:** Member C  **Needs:** P7 merged (shell, kit, `SectionsTable`, hooks); **P5 + P6 API contracts** (code against `__fixtures__` until B ships)
**Read first:** `00_UI_OVERVIEW.md` §2.4, §4, §5, §6; `PHASE_7_…` §5 (kit), §6.1 & **§6.4 (SectionsTable extension contract)**; backend contracts: `PHASE_5_…` §2–§5 (scope, matrix, endpoints) and `PHASE_6_…` §3–§4 (feedback summary shapes, `PUT /sections/:pk/faculty`, bulk-assign, unlinked/aliases). Existing for style: `src/components/annexureStudentCourses/StudentDetailModal.jsx` (detail modal), `CourseEditModal.jsx` (edit modal pattern).

> **Antigravity prompt header:** *Implement Phase 8. Do NOT edit any P7 file; extend only through the documented props (`cellRenderers`, `rowActions`, `columnsOverride`, `disabledReason`, `ctx`). The faculty picker is the product's most-used control — optimise for speed and keyboard use. Feedback shows aggregated scores only.*

---

## 1. Owns
```
src/pages/planning/FacultyAssignment.jsx          (replace P7 placeholder body)
src/pages/planning/DeanReview.jsx                 (replace P7 placeholder body)
src/services/planning/{workflowService.js,facultyService.js}
src/hooks/planning/{useFeedbackMap.js,useSectionEdit.js,useFacultySearch.js,useSubmission.js}
src/utils/planning/{creditSplit.js,facultyType.js,feedbackFormat.js,editPermissions.js}
src/components/planning/workspace/
   SubmissionBar.jsx  SubmitDialog.jsx  DepartmentSwitcher.jsx  WorkspaceStats.jsx
   FacultyPicker.jsx  FacultyOptionRow.jsx  FacultyPickerDetail.jsx  NewFacultyForm.jsx
   cells/PfNameCell.jsx  cells/SfNameCell.jsx  cells/TypeCell.jsx  cells/CreditsCell.jsx  cells/RemarkCell.jsx  cells/FeedbackCell.jsx
   CreditSplitPopover.jsx  BulkAssignModal.jsx  UnlinkedNamesDrawer.jsx  LoadWarning.jsx
   FeedbackChip.jsx  FeedbackPanel.jsx  FeedbackDrawer.jsx  Sparkline.jsx  LoadBar.jsx  FacultyTypeChip.jsx
src/components/planning/review/
   SubmissionsTable.jsx  ReviewDrawer.jsx  ReviewSectionsTab.jsx  ReviewFindingsTab.jsx  ReviewLoadTab.jsx
   ReturnModal.jsx  ApproveDialog.jsx  ReviewStats.jsx
src/**/__tests__/*
src/services/planning/__fixtures__/{scope_hod.json,scope_dean.json,submissions.json,faculty_search.json,feedback_summary.json,feedback_bulk.json,faculty_history.json,unlinked.json,findings_submit_blocked.json}
```
No edits to existing/P7 files. If you need a prop that doesn't exist, **stop and open an issue against P7** (do not fork).

---

## 2. Services & hooks

### 2.1 `workflowService.js`
`scope()`, `submissions(cycleId,{school_id,status})`, `findings(cycleId,deptId)`, `submit(cycleId,deptId,{note})`, `returnBack(cycleId,deptId,{note})`, `approve(cycleId,deptId,{note,force})`, `reopen(cycleId,{department_id,note})`, `notify(cycleId,{kind,department_ids})`. (`scope()` is also used by P7's `usePlanningScope` — export the same function; P7's hook calls it.)

### 2.2 `facultyService.js`
`search({q,scope,department_id,cycle_id,limit,signal})`, `feedbackSummary(id,{terms})`, `feedbackBulk(ids)`, `load(id,cycleId)`, `courseHistory(code,cycleId)`, `setFaculty(sectionPk, body)` (→ `PUT /sections/:pk/faculty`), `bulkAssign(body)`, `unlinked(params)`, `createAlias(body)`, `listAliases(facultyId)`.

### 2.3 Hooks
- **`useFeedbackMap(rows)`** — collects distinct `pf.faculty_id`/`sf.faculty_id` of the loaded rows, diffs against a module-level cache (`Map id → {data, ts}`, TTL 10 min), calls `feedbackBulk` **once** for the missing ids (chunks of 150), returns `feedbackMap` (`id → light|null`). Stale/unavailable (`meta.feedback_stale`) → silent; chips just show "—".
- **`useFacultySearch({departmentId, cycleId, scope})`** — debounced (300 ms) search with `AbortController`; min 2 chars; exposes `{results, isLoading, error}`; empty query returns `[]`.
- **`useSectionEdit({cycleId, patchRow, refetch, toast})`** — the *single* write path for faculty/remark edits:
  `save(row, patch, {label})` →
  1. optimistic `patchRow(row.section_pk, applyPatchLocally(row,patch))`;
  2. `setFaculty(pk,{...patch, expected_updated_at: row.updated_at})`;
  3. success → `patchRow(pk, response.data)`; surface `findings` (inline cell state) and `load_warnings` (toast `status:'warning'` "Prof X now at 14/12 credits"); `warnings` like `UNLINKED_NAME` → toast with action "Fix names";
  4. failure → revert via `patchRow(pk, row)`; `STALE` → `refetch()` + warning toast; `describeError` for the rest.
  5. **Undo:** success toast has an *Undo* button (5 s) which sends the inverse patch captured before step 1 (re-using `save` with `{silent:true}`).
  Keeps an in-flight set per `section_pk` so a second edit on the same row queues after the first.
- **`useSubmission(cycleId, departmentId)`** — loads the one submission row (`workflowService.submissions` filtered) + `refresh()`; exposes `status, completeness, reviewNote, submit(), canSubmit`.

### 2.4 Utils (unit-tested)
- `creditSplit.js`: `defaultCredits(C, hasSf)`, `splitFor(C, pfCredits)` → `{pf, sf}` (`sf = C − pf`), `isValidStep(x)` (multiple of 0.5), `clamp`.
- `facultyType.js`: `FACULTY_TYPES = ['Regular','Visiting','Adjunct','Academic Specialist']`, `normalizeType(raw)`; colour map from `tokens.js`.
- `feedbackFormat.js`: `formatAvg(v, scaleMax)` → `"4.4/5"`, `bandColor(band)`, `trendIcon(trend)`, `tooltipText(light)`.
- `editPermissions.js`: **UI mirror of the P5 matrix** (`canEditFaculty({scope, cycle, submission, departmentId})` → `{allowed, reason}`; `canSubmit(...)`, `canReview(...)`). Used only to pre-disable controls and write helpful tooltips; the server remains authoritative. Reasons (exact strings): `"Cycle is not open for faculty entry"`, `"Department plan was submitted — waiting for Dean review"`, `"Department plan is approved"`, `"Cycle is locked"`, `"You are not the HOD of this department"`, `"Baseline plans are read-only"`.

---

## 3. Shared components (the "feedback integration")

### 3.1 `FeedbackChip` (`data` = light summary or `null`, `size='sm'|'md'`, `scaleMax`)
`Tag` with colour per band — GOOD `green`, OK `yellow`, LOW `red`, none `gray` ("No feedback") — content: `★ 4.4/5` + trend icon (`ArrowTrendingUpIcon` green / `…DownIcon` red / flat dash). `Tooltip`: *"Latest 2025-26 Term 2: 4.5 · 212 responses · 6 terms"*; no data → *"No end-term feedback on record (new or visiting faculty)"*. `aria-label` carries the same text. Clicking opens `FeedbackDrawer` for that faculty (when `faculty_id` known).

### 3.2 `FeedbackPanel` (used inside the picker's detail pane and the drawer header)
Loads `feedbackSummary(id,{terms:4})` lazily (cache shared with `useFeedbackMap`). Shows: big overall avg + scale + band colour bar, trend, "N responses over T terms", `Sparkline` (inline SVG polyline of the last ≤6 term averages, 120×32, no library), latest-term rows (`term · avg · responses`), and — if a `courseCode` prop is given — a green highlight line when `by_course` contains it: **"Taught ACCT201 in 3 terms · avg 4.5"**, otherwise a muted "Has not taught this course".

### 3.3 `FeedbackDrawer` (right `Drawer`, `size="lg"`)
Header: name, designation, department, type chip, `LoadBar`. Sections: *Overall* (`FeedbackPanel`), *By term* (`Accordion`: term → course rows with instructor avg, course avg, responses, role), *By course* (table: course code, terms, avg, responses), footer note "Aggregated end-term scores only. Student comments are not shown." Link "Open in Faculty Feedback Dashboard" → `/faculty-feedback-dashboard` (admin only).

### 3.4 `LoadBar` / `LoadWarning`
`LoadBar` (`planned`, `workload`): thin `Progress` — green ≤ 100 %, orange 100–115 %, red > 115 %; label `8/12`. `LoadWarning` = orange `ExclamationTriangleIcon` + text "14/12" shown next to the name when `planned > workload`; tooltip lazily fetches `load(id,cycleId)` and lists `course_code · section_id · credits`.

---

## 4. **FacultyPicker** (`workspace/FacultyPicker.jsx`) — specification

Opens as a `Popover` (`placement="bottom-start"`, width 560 px, `isLazy`) anchored to a PF/SF cell; on `< md` renders as a bottom `Drawer` (full width). Props `{role:'PRIMARY'|'SECONDARY', row, departmentId, cycleId, scopeDefault, onSelect(payload), onClose, excludeFacultyId}`.

**Layout (two columns):**
- **Left (list, 320 px):**
  1. Search `Input` (autofocus, placeholder "Search faculty by name or employee ID…"), `Spinner` while loading.
  2. Scope toggle (`ButtonGroup isAttached size=xs`): **My department** (default) | **All faculty** (default `All` for admin and for `role==='SECONDARY'`).
  3. Results (max 15, keyboard-navigable `role="listbox"`): `FacultyOptionRow` = **Name** (bold) · designation (muted) / `FacultyTypeChip` · dept short name · `LoadBar` mini · `FeedbackChip size="sm"`. Excludes `excludeFacultyId` (PF cannot equal SF). Inactive faculty are hidden; the toggle `Show inactive` (admin only) reveals them with a grey "inactive" tag.
  4. **Empty query state:** heading "Suggested for {course_code}" → `courseHistory(code,cycleId)` top 5 (`avg`, `terms` shown, tag "Taught before" / "Assigned last year"); below it "Type to search all faculty".
  5. Footer actions: **Mark as TBD** (`is_tbd:true`), **Add a new / unlisted name…** (expands `NewFacultyForm`: Name (required), Type (Select), "New joiner / not in faculty list" `is_new` checkbox default on → payload `{name_raw, is_new:true, employment_type}`), **Clear** (only when a value exists → payload `null` for that role).
- **Right (detail, 240 px):** `FacultyPickerDetail` for the **highlighted** option (hover or ↑↓): name, type, department/area, `LoadBar` + "This cycle: 8/12 credits", then `FeedbackPanel courseCode={row.course_code}`. This is where the HOD sees the feedback score **before** committing.

**Behaviour**
- `↑/↓` move highlight, `Enter` select, `Esc` close, `Tab` to the Scope toggle. Mouse: single click selects.
- Selecting calls `onSelect({faculty_id, employment_type})` → the cell calls `useSectionEdit.save(...)`. The popover closes immediately (optimistic).
- **Warnings before commit (inline, non-blocking, in the detail pane):** over-load preview (`planned + row.credits > workload` → orange "Would reach 14/12"), `LOW` feedback band (red note "Below 70 % of scale in recent terms"), faculty already teaching **another section at the same course** (informational).
- Handles API errors in-place (red text) without closing.
- Accessibility: `aria-activedescendant`, announces count of results (`aria-live="polite"`).

---

## 5. Faculty Assignment page (`FacultyAssignment.jsx`)

Wrap in `<PlanningGuard require="planner">`. `PageShell title="Faculty Assignment" subtitle="Assign primary and secondary faculty for your department's sections"`.

**State/URL:** `?cycle=&dept=&q=&batch=&semester=&faculty_status=&page=`. `DepartmentSwitcher` lists `scope.departments` (admin: all departments from `lookupService.departments()`); a user with exactly one department has it preselected and the switcher hidden; with none → `EmptyState`.

**Zone 1.5 — `SubmissionBar`** (sticky under the title): left: `StatusChip kind="submission"` + cycle chip; middle: completeness `Progress` (`pct`) with text "**42 of 61** sections have a Primary Faculty · 12 TBD · 7 missing · 2 credit mismatches" (each count is a clickable chip that applies the matching grid filter: `faculty_status=tbd|missing`, `credits_ok=false`→ see note ‡); right: **Submit for review** (blue, HOD/admin only) / read-only status text. State variants:
- `RETURNED` → red `Alert` above the grid: **"Returned by Dean — {review_note}"** + date; submit re-enabled.
- `SUBMITTED` → blue info "Submitted {relative time}. Editing is locked until the Dean responds." (grid read-only).
- `APPROVED` → green, read-only. Cycle not in FACULTY_ENTRY → grey "Not open for faculty entry yet" (grid read-only if status < FACULTY_ENTRY; the page is reachable but the empty state says so).
- Deadline: if `cycle.config.deadline` exists show "Due {date}" (orange within 3 days, red when past).
‡ `credits_ok` has no API filter in P4. **Do not filter client-side**; instead show the count only (non-clickable) and offer the *Findings* link ("View details") that opens `SubmitDialog`'s findings preview without submitting.

**`SubmitDialog`** — on open calls `workflowService.findings(cycleId, deptId)` → shows `FindingsList` (ERROR first). If ERROR findings exist → primary button disabled with text "Fix N errors to submit" + each finding's *Open in grid* jumps to the row (sets `?section=<pk>` → scrolls to and flashes the row; implement via `scrollToIndex` after a fetch with `offering` filter). If only WARNs (e.g. TBD allowed) → checkbox "I understand N sections are still TBD". Optional note `Textarea`. Confirm → `submit()`; `422 SUBMIT_BLOCKED` re-renders returned findings; success → toast + `useSubmission.refresh()`; `ENGINE_DOWN` → explanatory alert.

**Zone 2 — `WorkspaceStats`** (4 tiles): *Sections* · *Credits to teach* (Σ course credits of the department's sections) · *Assigned* (`with_pf / sections` %) · *Faculty load alerts* (distinct faculty over workload; click opens a popover list). Data from `useSubmission` completeness + `submissions` row; load alerts from `GET /cycles/:id/summary/faculty-load?department_id=` (P9-A; hide the tile if the endpoint 404s).

**Zone 3 — Toolbar:** search, Filters (reuse `GridFilterDrawer` via `columns` props from P7 §4.3 with the faculty-relevant subset: batch, semester, area, faculty_status, employment_type, has_remark, merged), quick chips (`Missing primary`, `TBD`, `No remark`), **Fix unlinked names (N)** button (opens `UnlinkedNamesDrawer`; N from `facultyService.unlinked({cycle_id, limit:1}).meta.total`, hidden when 0), **Select** toggle → **Assign faculty to selected…** (`BulkAssignModal`), column picker, `Export my department` (→ `/planning/reports?cycle=&dept=` — P9).

**Grid:** `useSectionsQuery(cycleId, {department_id: dept, ...filters})` + `<SectionsTable mode="FACULTY" … />` with:
```js
visibleColumnKeys = ['batch','semester','course_code','course_title','credits','section_id','capacity','area','pf_type','pf_name','pf_credits','pf_feedback','sf_name','sf_type','sf_credits','remark']
cellRenderers = { pf_name: PfNameCell, sf_name: SfNameCell, pf_type: TypeCell('PRIMARY'), sf_type: TypeCell('SECONDARY'), pf_credits: CreditsCell('PRIMARY'), sf_credits: CreditsCell('SECONDARY'), remark: RemarkCell, pf_feedback: FeedbackCell }
columnsOverride = [...P7 SECTION_COLUMNS, { key:'pf_feedback', label:'PF Feedback', width:120 }]   // inserted after pf_credits
ctx = { cycle, scope, department, feedbackMap }
disabledReason = row => editPermissions.canEditFaculty({scope, cycle, submission, departmentId: row.department_id}).reason
rowActions = row => [
  { key:'copy-offering', label:'Copy this faculty to other sections of this course', … },   // bulk-assign FILL_EMPTY
  { key:'clear', label:'Clear faculty', … },
  { key:'history', label:'View history' },               // reuse P7 HistoryDrawer? NO — import it (read-only reuse is allowed)
  { key:'feedback', label:'View faculty feedback', isDisabled: !row.pf?.faculty_id } ]
```
**Cells**
- `PfNameCell` / `SfNameCell`: display = name (`Tooltip` full), `FacultyTypeChip` is its own column; `TBD` → red outline `Tag`; `is_new` → blue "NEW" pill; unlinked (`faculty_id==null && !is_tbd && name`) → amber dot + tooltip "Name not linked to a faculty record — Fix names"; `LoadWarning` when over-loaded (from `feedbackMap`-adjacent `loadMap`? → use `ctx.loadMap` fetched with `useFeedbackMap`-style batching: **P6 `search` already returns `planned_load`; for the grid use `GET /cycles/:id/summary/faculty-load?department_id=`** once per page and index by `faculty_id`). Click/Enter opens `FacultyPicker`; SF empty shows a muted "+ Add secondary".
- `TypeCell`: `Select size="xs"` of `FACULTY_TYPES`, auto-filled when a faculty is picked, editable (saves `employment_type` with the *same* faculty reference — body `{primary:{faculty_id,employment_type}}`); disabled when no name or TBD-with-no-type? (TBD may still choose a type, since Excel records e.g. *Visiting* for TBD).
- `CreditsCell`: PF credits read-only muted when no SF (equals course credits). When SF exists both are editable `NumberInput step=0.5`; editing one opens `CreditSplitPopover` (two linked inputs + slider; invariant `pf+sf=C`; Apply). Red outline when `credits_ok===false`, tooltip "PF 2 + SF 0 ≠ 3 credits".
- `RemarkCell`: click-to-edit `Input` (≤ 500; counter at 450); saves on blur/Enter via `save(row,{remark})`; shows `…` truncation + tooltip full text.
- `FeedbackCell`: `FeedbackChip` from `ctx.feedbackMap[row.pf.faculty_id]` (loading → `Skeleton`).
- Every editing cell checks `disabledReason(row)`: when set, renders read-only with a small `LockClosedIcon` and the reason in a tooltip.
- **Keyboard:** `Tab`/`Shift+Tab` move across editable cells of a row; `Enter` opens editor/picker; `Esc` cancels; `Ctrl/⌘+Z` triggers the last Undo (only within 5 s of the toast).

**`BulkAssignModal`** (selection ≥1): mode `Fill empty only` (default) | `Overwrite`; Primary faculty via embedded `FacultyPicker` (inline variant) or "Mark TBD"; optional Secondary with fixed credits; remark (optional); preview line "N selected · M already assigned will be skipped"; result view lists `skipped[{section_pk,reason}]` with human text map (`ALREADY_ASSIGNED`, `OUT_OF_SCOPE`, `SF_CREDITS_TOO_LARGE`) and `load_warnings`.

**`UnlinkedNamesDrawer`** — list from `facultyService.unlinked({cycle_id, limit:50})`: each item card: raw name, "used in N sections" + course chips, suggestions as one-click buttons *"Link to Jaslene Bawa · Finance"* (calls `createAlias({raw, faculty_id, apply_to_cycle_id: cycleId})` → toast "Linked 4 sections"; item disappears), **"Search another person…"** (opens inline `FacultyPicker` → same alias call), and for `joint:true` an `Alert` "Contains several names — split into Primary and Secondary" + button "Open sections" (applies `q=<name>` filter). Footer: "Linking remembers this spelling for future cycles".

---

## 6. Dean Review page (`DeanReview.jsx`)

`<PlanningGuard require="planner">` and inner check `scope.can.review`; otherwise `EmptyState` "Dean review is available to school Deans and administrators."
`PageShell title="Dean Review" subtitle="Review department plans, send them back, or approve"`. School `Select` (Dean's `scope.schools`; admin: all; single school preselected). URL `?cycle=&school=&dept=`.

**`ReviewStats`**: tiles *Departments* (applicable) · *Awaiting review* (SUBMITTED, blue) · *Returned* (red) · *Approved* (green) · *Not started* (OPEN). From `submissions().meta.counts`. Banner when `meta.all_submitted`: "All departments have submitted" (admin sees *Move cycle to Under Review* button → `cycleService.transition`).

**`SubmissionsTable`** (`DataTable`, ≤ 40 rows, no virtualization needed): Department · HOD · Status chip · **Completeness** (`Progress` + `pct%`; tooltip counts) · TBD · Missing PF · Credit mismatches · Remarks · Submitted (relative, `date-fns formatDistanceToNow`) · Reviewed · Actions. Row actions: **Review** (opens `ReviewDrawer`), **Approve** (enabled when `SUBMITTED`), **Return** (enabled when `SUBMITTED`), admin: **Reopen**, **Remind** (`notify REMINDER`, disabled if status approved/submitted). Default sort: SUBMITTED first, then RETURNED, OPEN, APPROVED. Multi-select + **Remind selected** (admin).

**`ReviewDrawer`** (`size="full"` on `< lg`, else `xl`), header: department, school, HOD name/e-mail-free (name only), `StatusChip`, completeness. Tabs (lazy):
1. **Sections** (`ReviewSectionsTab`): `useSectionsQuery(cycleId,{department_id})` + `<SectionsTable mode="FACULTY">` with the same cell renderers as §5 (Dean **can edit** PF/SF/remark when the matrix allows; `disabledReason` explains otherwise). Extra columns visible: `pf_feedback`, `sf_name`. Filter presets chips: *TBD*, *Missing*, *Has remark*, *Low feedback* (client highlight only: rows whose `feedbackMap` band is `LOW` get a left red border; no filtering).
2. **Findings** (`ReviewFindingsTab`): `workflowService.findings` → `FindingsList` (rule titles from the shared map) with counts; `Re-check` button.
3. **Load** (`ReviewLoadTab`): table from `summary/faculty-load?department_id=` — Faculty · Type · Planned · Workload · Δ (red when over) · Sections · feedback chip; sorted by Δ desc; footer "Required faculty = ⌈credits/12⌉" using the cycle's workload value (read from `cycle.workload_credits_per_faculty`).
4. **Remarks**: sections with non-empty remark (`has_remark=true`) as a simple list (course, section, remark) — Dean can read remark intent ("Requested Saturday class") quickly.
Footer (sticky): **Return to HOD** (red outline) · **Approve** (green). Both disabled unless status `SUBMITTED` (tooltip explains).
- `ReturnModal`: required `Textarea` (≥ 10 chars, live counter), quick-insert chips ("Assign faculty for TBD sections", "Fix credit split", "Add remark for visiting faculty"), submit → `returnBack`.
- `ApproveDialog`: runs `findings` first; ERROR findings → blocked with list (admin sees *Force approve* checkbox + required reason, sends `force:true`); else confirm with optional note. On success refetch submissions; next-department shortcut "Review next awaiting department →".
Email deep link opens the drawer directly (`?dept=`).

---

## 7. Edge cases & rules
- **Multiple roles:** a user who is HOD of Dept A and Dean of School X sees both pages populated; per-department `disabledReason` governs each row.
- **Admin:** may open any department; edits allowed until LOCKED; banner "Editing as administrator".
- **Concurrent editing:** `STALE` → row refetch + toast; never overwrite silently.
- **Visiting faculty not in system:** `NewFacultyForm` → stays unlinked until an admin or the HOD links it via *Fix unlinked names* (no data loss).
- **Feedback availability:** `feedback_stale:true` → tiny "feedback refreshing" caption in the picker footer; never block selection.
- **Privacy:** only `FEEDBACK_READ` roles can open the drawer; no comments, no per-question detail anywhere.
- **Performance:** at most one `feedbackBulk` and one `faculty-load` request per page change; picker search is the only per-keystroke call (debounced, aborted).
- **Mobile (< md):** the workspace is **read-only** with a banner "Use a laptop to edit"; the picker drawer is allowed for single edits but bulk/selection hidden.

## 8. Tests
- Unit: `creditSplit` (3 credits: pf 2 → sf 1; 0.25 invalid), `editPermissions` (full matrix mirror, table-driven), `feedbackFormat`, `facultyType`.
- Component: `FeedbackChip` (4 bands + null), `FacultyPicker` (keyboard ↑↓/Enter/Esc, excludes `excludeFacultyId`, empty-query suggestions, TBD & new-name payloads), `CreditsCell` (split invariant), `SubmitDialog` (blocked vs warn-only), `ReturnModal` (min length), `useSectionEdit` (optimistic revert on error, STALE path, undo).
- Fixtures drive a Storybook-less "demo page" at `/planning/workspace?mock=1`.

### Manual QA (paste into PR)
1. HOD (single dept): lands on workspace; dept auto-selected; only own sections visible; admin banner absent.
2. Assign PF by search; feedback chip + detail pane appear **before** selecting; chip persists in the row afterwards.
3. Add SF → credits split popover enforces `pf+sf = C`; V005 outline disappears when valid.
4. Pick a faculty already at 12/12 → orange "Would reach 14/12" preview; saved row shows `LoadWarning`.
5. Mark TBD; add unlisted name (NEW pill); **Fix unlinked names** links it and the pill disappears.
6. Select 5 sections → bulk assign (Fill empty) → result lists skipped reasons.
7. Submit with an ERROR finding → blocked; fix → submit succeeds; grid becomes read-only with lock tooltips.
8. Dean: sees only own school; Return without note blocked; Return with note → HOD sees red Alert + can edit; HOD resubmits; Dean approves → all approved banner.
9. Undo within 5 s restores the previous faculty; after 5 s button is gone.
10. 1366×768: no horizontal page scroll (only the grid scrolls); phone: read-only.

## 9. Acceptance checklist
- [ ] Every P5/P6 endpoint in `00_UI_OVERVIEW.md` §6 is used by at least one screen (except `reopen/notify`, admin-only buttons in Review).
- [ ] Faculty picker shows feedback score + workload **before** commit; works fully by keyboard.
- [ ] No N+1: network log shows 1 `feedback-bulk` per page load; picker search aborts stale requests.
- [ ] Submit/Return/Approve flows exactly match P5 states; UI never offers an action the matrix forbids (but still handles 403/409 gracefully).
- [ ] Zero edits to P7 files; all extension points used as documented.
- [ ] DoD in `00_UI_OVERVIEW.md` §7.
