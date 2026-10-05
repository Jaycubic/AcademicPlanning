# PHASE 11 — UI: Planning Home, Guided Start, Next-Step Guidance & In-App Help

**Why:** after P7–P9 the user must already know the process to use the tabs. P11 adds the **front door** (Planning Home), a **"Start Academic Planning"** wizard, a **Next-Step banner** on every planning page, a **hand-off from Course Allocation**, and **plain-language help** that explains what a *Planning Cycle* is.
**Owner:** Member C  **Needs:** P7, P8, P9-B merged; **P10 API** (code against fixtures until A ships)
**Read first:** `00_UI_OVERVIEW.md` §2, §4, §5; `PHASE_10_GUIDED_START_API.md` §2 (payloads are the contract); `PHASE_7_…` §2 (navigation), §5 (`PageShell`, `StatusChip`, `JobProgress`, `FindingsList`); existing `src/pages/AnnexureStudent.jsx` (header zone + `handleCompleted` toast), `src/pages/Dashboard.jsx` (card style only).
Companion client document: **`Academic_Planning_Guide.docx`** — the help-drawer copy in §6 must match it word-for-word (single source of wording).

> **Antigravity prompt header:** *Make the planning journey self-explanatory. Do not duplicate logic: every button on Planning Home calls the same services the Console/Workspace pages use. Copy text exactly from §6. Only edit the files listed under Edits.*

---

## 1. Owns / Edits
**Create**
```
src/pages/planning/PlanningHome.jsx
src/services/planning/guideService.js
src/hooks/planning/{useReadiness.js,useStartContext.js}
src/utils/planning/{journey.js,helpContent.js}
src/components/planning/guide/
   JourneyRoadmap.jsx  JourneyStep.jsx  NextStepCard.jsx  StartPlanningWizard.jsx  PipelineRunPanel.jsx
   CycleExplainer.jsx  CycleFactsCard.jsx  RoleCards.jsx  NextStepBanner.jsx  HelpDrawer.jsx  HelpButton.jsx
   AllocationHandoff.jsx  InfoTip.jsx  StaleDataAlert.jsx
src/services/planning/__fixtures__/{start_context.json,readiness_blocked.json,readiness_midway.json,readiness_hod.json,pipeline_result.json}
src/**/__tests__/*
```
**Edit (exactly these, minimal diffs)**
```
src/constants/navigation.js            (+ "Planning Home" as FIRST child of Academic Planning; landing for ALL roles — §2)
src/App.jsx                            (+1 route /planning/home, inside the existing PLANNING ENGINE block)
src/components/planning/PageShell.jsx  (render <NextStepBanner/> under the title; +<HelpButton/> next to CycleSwitcher)  [P7 file — approved exception]
src/components/planning/CycleSwitcher.jsx (label + tooltip text only, §5)                                               [P7 file — approved exception]
src/pages/AnnexureStudent.jsx          (+ <AllocationHandoff/> in Zone 1 and in the completion toast, §4)
```

---

## 2. Navigation change
`navigation.js` — Academic Planning children become (order = the journey):
```
1 Planning Home        /planning/home       roles: ['admin','Faculty','user','AdminLite']  landingRoles: ALL of those   ← new default landing
2 Course Allocation    /annexureStudent
3 Planning Console     /planning/console    (admin)
4 Planning Grid        /planning/grid       (admin)
5 Faculty Assignment   /planning/workspace
6 Dean Review          /planning/review
7 Reports & Export     /planning/reports
```
Icon: `MapIcon` (Heroicons v2 outline). `activePrefixes:['/planning/home']`. Remove `landingRoles` from the other items (Home is the landing for everyone). `/planning` redirect → `/planning/home` (edit the P7 `Navigate`). **Result:** clicking the sidebar's "Academic Planning" always opens Planning Home.

---

## 3. Planning Home (`PlanningHome.jsx`) — the front door

`PageShell title="Academic Planning" subtitle="Turn course allocation into next year's teaching plan — step by step"`. Not wrapped in admin guard; content adapts to role (`usePlanningScope`). Data: `useStartContext()` (`GET /start-context`) always; `useReadiness(cycleId)` when a cycle is selected.

### 3.1 State A — no cycle for the newest allocation year (first-time / new year)
Hero card (`TOKENS.gradientBg`, white text):
- Title: **"Start Academic Planning for AY 2027-28"** (year from `suggested.academic_year`).
- Body: one sentence + 3 fact chips from `ledger_years[0]`: *"2,310 students allocated · 120,441 course records · 6 batches"*.
- Primary button **Start planning** (admin) → `StartPlanningWizard`. For non-admins: text "Your administrator has not started AY 2027-28 yet." (no button).
- If `blockers` non-empty: red `Alert` listing each blocker with a **button to its `route`** (e.g. "Run Course Allocation") — hero button disabled.
Under the hero: `CycleExplainer` (§3.4) and `RoleCards` (§3.5).

### 3.2 State B — a cycle is selected (the **roadmap** view)
Layout: left (≈ 62 %) `JourneyRoadmap`; right (≈ 38 %) sticky column: `NextStepCard` on top, `CycleFactsCard` below.
- **`JourneyRoadmap`** — vertical stepper of the 12 readiness steps grouped under 4 headings with a coloured rail: **1 Prepare** (`LEDGER`, `SETUP`), **2 Generate the plan** (`PREFLIGHT`, `DEMAND`, `COPY_FORWARD`, `SECTIONING`, `DATA_QUALITY`), **3 Fill in faculty** (`OPEN_FACULTY_ENTRY`, `FACULTY_ENTRY`, `REVIEW`), **4 Finish** (`LOCK`, `EXPORT`). Each `JourneyStep`: state icon (✔ DONE green, ● IN_PROGRESS blue with mini progress, ! NEEDS_ATTENTION orange, ⛔ BLOCKED red, ○ READY blue outline, ◌ OPTIONAL grey, 🔒 LOCKED_OUT grey), **title**, one-line description (from `journey.js` copy table, §6.1), owner chip (`Admin` / `HOD` / `Dean`), key metric ("42 of 61 sections have faculty"), and the CTA button from `readiness.steps[i].cta` (route → `navigate`, action → `runAction`). `stale:true` → `StaleDataAlert` inline ("Course allocation changed after demand was calculated — recalculate") with the CTA.
- **`NextStepCard`** — highlights `next_step_key`: big title "**Next: Recalculate demand**", why it matters (copy table), the CTA button (primary), and "**Run everything automatically**" secondary button (admin; visible when the next step is within `PREFLIGHT…SECTIONING`) → `PipelineRunPanel`. If the next step belongs to another role: "Waiting for **HODs** — 3 of 13 departments have submitted" + secondary button *Send reminder* (admin, `notify REMINDER`).
- **`CycleFactsCard`** — the cycle at a glance: academic year, `StatusChip`, "Planning year **(cycle)**" help tip, created date, prior cycle used, default capacity, counts (offerings, sections, departments submitted). Link *Change settings* → `/planning/console?tab=settings`.
- **Action runner (`runAction`)** — maps readiness `cta.action` to services and reports through `usePlanningJob` + `JobProgress` inline in the step row: `RUN_PREFLIGHT` → `pipelineService.preflight` (sync; show `FindingsList`-style summary in an expandable row), `RUN_DEMAND`, `RUN_COPY_FORWARD` (opens the existing P7 `CopyForwardModal` by importing it — allowed read-only reuse), `RUN_SECTIONING` (`generateSections {mode:'FILL_MISSING'}`), `ADVANCE_CYCLE` (`ConfirmDialog` → `transition`), `LOCK_CYCLE` (`ConfirmDialog requireText="LOCK"`). After any action `useReadiness.refetch()`.

### 3.3 `StartPlanningWizard` (modal, 3 short steps; admin only)
Uses `start-context.suggested` as defaults; **every question has a one-line "why" under it**.
1. **Which year?** — Academic year (editable text, prefilled), "Course allocation data used" (read-only select of `ledger_years`, shows student/record counts). Warning if the chosen ledger year has `with_source_type_pct<100` (link to Course Allocation).
2. **Reuse last year's plan?** — radio: *Copy first-year, postgraduate and Foundation Core classes from [prior cycle label] (recommended)* | *Copy from Foundation Core Records* | *Start empty*; sub-radio faculty: *Keep Regular faculty names only (recommended)* | *No faculty* | *All faculty*. Helper: "Second-, third- and fourth-year classes are always calculated from students' Major/Minor choices, never copied."
3. **Class size** — Default capacity per section (NumberInput, 40), helper "You can change it per course later (Planning Console → Capacity Policies or in the Grid)". Summary box of choices.
Footer: **Create plan** (creates only) and **Create and run planning** (primary, `POST /cycles/start {run_pipeline:true}`) → closes wizard, selects the new cycle (`?cycle=`), shows `PipelineRunPanel`.

### 3.4 `PipelineRunPanel` (also used by NextStepCard)
Live list of the 5 automatic steps (Check data · Calculate demand · Copy last year's plan · Create sections · Validate) with per-step state from `planning:job` progress events `{step,index,total,state,summary}` (socket) or `GET /jobs/:id` polling fallback (via `usePlanningJob`). Finished states: all done → green "Plan generated — N sections for M courses" + button **Open Planning Grid**; `BLOCKED` → red with the blockers and their fix-buttons; `NEEDS_ATTENTION` → orange "Plan generated, but N data issues need fixing before faculty entry" + `FindingsList` (top 10) + **Fix issues** (→ Console `?tab=owners` or `pipeline`); `FAILED/ENGINE_DOWN` → red with *Retry from this step* (re-enqueue `steps` = remaining).

### 3.5 `CycleExplainer` and `RoleCards`
- `CycleExplainer` — a collapsible card (open by default until the user dismisses; remembered in `localStorage['planning.explainer.dismissed']`) titled **"What is a planning cycle?"** with the exact text of §6.2 and a 6-stage mini timeline (Draft → Demand ready → Sectioned → Faculty entry → Under review → Locked) that highlights the current stage. Link "Read the full guide" → opens `HelpDrawer`.
- `RoleCards` — three cards "If you are the **Administrator / HOD / Dean**": what you do, which tab, one button each (admin → Console, HOD → Faculty Assignment, Dean → Dean Review). The card matching the user's `scope` is highlighted ("This is you").

---

## 4. Hand-off from Course Allocation (`AnnexureStudent.jsx`, small edit)
`AllocationHandoff` props `{variant:'header'|'toast'|'banner'}` uses `useStartContext()`:
- **Header** (Zone 1, left of *Run Course Allocation*): button **"Continue to Academic Planning →"** (`ArrowRightIcon`, variant `outline`, blue) → `/planning/home`. Hidden for roles that cannot see planning.
- **Banner** (below Zone 1; only when `start-context.suggested` exists, i.e. the newest allocation year has no cycle): blue `Alert` "Course allocation for **2027-28** is ready — the next step is to start academic planning." + **Start Academic Planning** (admin → `/planning/home?start=1`, which auto-opens the wizard) .
- **Completion toast**: in the existing `handleCompleted`, add `description` second sentence "Next: start Academic Planning" and an action button → `/planning/home?start=1`. Do **not** change any allocation logic.

`PlanningHome` reads `?start=1` once, opens the wizard if the user is admin and State A applies, then removes the param (`replace`).

---

## 5. Next-step banner & cycle wording (all planning pages)
- **`NextStepBanner`** (rendered by `PageShell`, slim `Alert variant="subtle"`, dismissible per session): role-aware sentence from `readiness` + a button.
  Admin: "**Next step:** Calculate demand" → `Open Planning Console` (route or run action). HOD: "**Your department (Finance):** 42 of 61 sections have faculty — assign the rest and submit" → `Go to Faculty Assignment`. Dean: "3 departments are waiting for your review" → `Open Dean Review`. Not shown on Planning Home, nor when `next_step_key` is null/locked. Never blocks content; if `readiness` fails to load render nothing.
- **Wording change everywhere the cycle is shown:** the dropdown caption becomes **"Planning year"** with a small ⓘ `InfoTip`: *"Each planning year is one 'cycle' — a complete plan for one academic year (e.g. AY 2027-28), with its own settings, classes, faculty and approvals."* Items: `AY 2027-28 · Sectioned`; baseline items prefixed with a yellow "Excel copy" tag (tooltip *"A frozen copy imported from the Excel plan, used only for comparison"*). Internal code/param names stay `cycle`.
- **`HelpButton`** (`QuestionMarkCircleIcon`, next to the switcher) opens `HelpDrawer` at the section relevant to the current route (`/planning/grid` → "The Planning Grid", etc.).

---

## 6. Wording (single source: `utils/planning/helpContent.js` & `journey.js`) — **copy exactly**

### 6.1 Journey step copy (`journey.js`)
| key | title | one-line description | why it matters (NextStepCard) |
|---|---|---|---|
| LEDGER | Course allocation is up to date | Students must be allocated to their courses first. | The plan counts how many students need each course; without allocation there is nothing to count. |
| SETUP | Review planning settings | Check class size (40), tail rule and workload (12 credits). | These settings decide how many sections are created. |
| PREFLIGHT | Check data | Make sure Major/Minor and Annexure data are complete. | Catches students without a Major and missing rules before they cause wrong numbers. |
| DEMAND | Calculate demand | Count students per course, per batch and semester. | This is the number of seats each course must provide. |
| COPY_FORWARD | Copy last year's fixed classes | Bring over first-year, postgraduate and Foundation Core classes. | These classes do not depend on Major/Minor choices, so they are reused. |
| SECTIONING | Create sections | Split each course into sections (A, B, C…) of the class size. | Example: 300 students at 40 per section → 6 sections of 40 and 2 of 30. |
| DATA_QUALITY | Fix data issues | Every course needs a department; every course needs a section. | Deans and HODs only see courses that belong to their department. |
| OPEN_FACULTY_ENTRY | Open for HODs | Release the plan to HODs to fill in faculty. | Faculty entry starts only after the structure is correct. |
| FACULTY_ENTRY | HODs assign faculty | Primary/Secondary faculty, type and remarks. | The plan is incomplete until every section has faculty (or is marked TBD). |
| REVIEW | Deans review | Deans approve or return each department's plan. | Approval makes the department's plan official. |
| LOCK | Lock the plan | Freeze the plan so it can no longer change. | A locked plan is safe to share and export. |
| EXPORT | Export to Excel | Download the plan in the familiar Excel format. | Same tabs and columns as the manual workbook. |

### 6.2 "What is a planning cycle?" (`CycleExplainer`, also first section of `HelpDrawer`)
> **A planning cycle is one complete academic-year plan.** Think of it as a folder for "AY 2027-28": it holds that year's settings (like class size), every course the university will run, the sections of each course, the faculty assigned, and the approvals from HODs and Deans.
> **Why a separate cycle per year?** So last year's finished plan stays untouched while you build this year's, and the two can be compared.
> **The dropdown at the top ("Planning year")** simply chooses which year's plan you are looking at. Everything on the page — numbers, tables, buttons — belongs to that year.
> **A cycle moves through six stages:** Draft → Demand ready → Sectioned → Faculty entry → Under review → Locked. The stage is shown next to the year and tells you what everyone can do right now.
> **"Excel copy" years** are frozen imports of the old manual workbook. They are read-only and exist so you can check that the system produces the same numbers.

### 6.3 `HelpDrawer` sections (accordion, same order as the Word guide): *What is a planning cycle?* · *The journey in 12 steps* · *Who does what* · *Planning Console* · *Planning Grid* · *Faculty Assignment* · *Dean Review* · *Reports & Export* · *Section IDs and capacity* · *Glossary* · *FAQ*. Text for sections 4–11 is taken from the Word guide (`Academic_Planning_Guide.docx` §5–§9); store it in `helpContent.js` as markdown strings rendered with a tiny renderer (headings, bold, bullets only — **no new dependency**).

### 6.4 Tooltips (`InfoTip`) — use on these labels
Cycle/Planning year (6.2 short), Baseline ("Excel copy… comparison only"), Locked section ("The engine never changes a locked section"), Capacity source chip, Demand ("Students who need this course"), PF/SF ("Primary / Secondary faculty — their credits must add up to the course credits"), TBD ("To be decided — faculty not yet chosen"), Workload ("12 credits ≈ one full-time teaching load"), Sufficiency ("Faculty available − faculty required").

### 6.5 Empty states (exact copy)
- No cycles: "No planning year yet. Start Academic Planning to create AY {next year}."
- HOD without sections: "Nothing to plan for your department yet. The administrator is still preparing the plan."
- HOD outside FACULTY_ENTRY: "Faculty entry has not opened yet. You will receive an e-mail when it does."
- Non-planner: "You are not set up as an HOD or Dean. Ask an administrator to link your e-mail."

---

## 7. Hooks & service
`guideService`: `startContext()`, `startCycle(body)`, `readiness(cycleId)`, `runPipeline(cycleId, body)` (202 → `{jobId}`).
`useStartContext()` — module cache 60 s, `refetch`. `useReadiness(cycleId)` — fetch on mount/cycle change, `refetch()`, re-fetch automatically on socket `planning:job` `completed` and after every mutation event the pages already emit (export a tiny `emitPlanningChanged()` from `guideService` and call it in `useSectionEdit`/`SubmissionBar` success handlers — **additive one-liners only if those files are open to change; otherwise poll every 60 s while the tab is visible**).

## 8. Tests
- Unit: `journey.js` copy table covers every readiness key (fail if a key is missing); `helpContent` has all 11 sections; `nextStepFor(role, readiness)` (admin/HOD/Dean sentences).
- Component: `JourneyRoadmap` renders each state icon; `NextStepCard` shows "Run everything" only for automatable steps; `StartPlanningWizard` default values from fixture & disables on blockers; `PipelineRunPanel` handles DONE / BLOCKED / NEEDS_ATTENTION / FAILED fixtures; `AllocationHandoff` hidden without planning roles; `NextStepBanner` role variants.
- Mock mode: `/planning/home?mock=1` renders both states A and B from fixtures.

## 9. Manual QA (paste into PR)
1. Fresh DB year: Course Allocation page shows the blue banner and header button; click → Planning Home hero → Start planning → wizard → *Create and run planning* → panel shows 5 steps live → "Plan generated".
2. Re-run Course Allocation afterwards → Planning Home flags **Calculate demand** as stale with the recalculate button.
3. Planning Home as HOD: roadmap visible (read-only), no admin buttons, banner says how many sections still need faculty.
4. As Dean: "waiting for your review" count matches Dean Review table.
5. The dropdown now reads "Planning year"; ⓘ tooltip text matches §6.2; baseline items show "Excel copy".
6. Help button on each planning page opens the matching section; wording equals the Word guide.
7. Sidebar → *Academic Planning* always lands on Planning Home; all other pills unchanged.
8. 1366×768: roadmap + side column fit without horizontal scroll; phone: single column, read-only.

## 10. Acceptance checklist
- [ ] A new admin can go from Course Allocation to a generated plan **without opening any other tab**, guided only by Planning Home.
- [ ] Every readiness step key renders with title, description, owner, state and CTA.
- [ ] Wording equals §6 / the Word guide (diff check in PR).
- [ ] Only the files in "Edit" were touched, each with a minimal diff.
- [ ] DoD in `00_UI_OVERVIEW.md` §7.
