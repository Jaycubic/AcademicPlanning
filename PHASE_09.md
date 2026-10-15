> **Before you start:** read `00_README_START_HERE.md` (rules R1–R6, assumptions A1–A5, architecture). SQL for this project is in `../WORKFLOW_MIGRATIONS.sql`.
> [← PHASE_08.md](PHASE_08.md) · [PHASE_10.md →](PHASE_10.md)

# Phase 9 — ELECTIVES stage (tag review, retain/drop/freeze, force allocate, low-enrolment)
**Goal:** the separate elective path: tags → decisions → selections → forced seats.
**Backend (create)** `service/planning/electives/electiveService.js`, controller, routes `/cycles/:id/electives/*`:
- `GET /electives/courses` — elective courses with `eligible`, `selected`, `forced`, `headcount`, decision, plus `low_enrolment` flag (`headcount < config.electives.minEnrolment`, default 10).
- `GET /electives/students/:studentId` — their tagged electives, selections, conflicts, allocated core credits.
- `POST /electives/force` body `{ scope: { students:[ids] } | { batch, major?, minor?, course_code }, course_code, reason }` → upgrades `ELIGIBLE`→`FORCED` (or inserts an `ELIGIBLE` row first if the student lacks one but the Annexure row exists for their batch+area). **Runs the conflict check (R4)**: conflicting students are skipped and returned in `{skipped:[{student_id, conflict_with}]}`; admin may re-submit with `override:true` + reason (recorded). Sets `locked=true`, `decided_by`.
- `POST /electives/unforce`, `POST /electives/release` (SELECTED/FORCED → ELIGIBLE, e.g. after a drop).
- `GET /electives/credit-shortfall` — students whose allocated (+selected+forced) credits for the term are below `config.allocation.minTermCredits[program]` (A4); returns suggested electives from their own tags ordered by current enrolment. Hidden/empty until the value is set.
- `GET /electives/needs-reselect` — students holding SELECTED/FORCED in a DROPPED/FROZEN elective.
- `POST /electives/low-enrolment/drop` — bulk drop from the suggested list (uses the P8 decision upsert).
- Export: *Elective courses*, *Selections*, *Forced allocations*, *Needs re-selection*, *Credit shortfall*, *Student × elective matrix*.
**Frontend** `stages/ElectivesStage.jsx` with tabs: **Courses** (retain/freeze/drop actions; low-enrolment badge; "Force allocate…" opens `ForceAllocateDrawer.jsx` with scope picker batch → major/minor → students, preview with conflicts, reason), **Students** (search a student; see tags, mark forced), **Selections** (links to P10 import), **Needs re-selection**, **Credit shortfall**. `ElectiveStatsRow.jsx`: Electives tagged · Retained · Frozen · Dropped · Selections matched · Forced seats · Students short of credits (if configured) · Low-enrolment electives.
**Tests:** force with/without conflict, override recorded, group scope expansion, reselect list.
**Done when:** force allocating a group raises headcount in the review grid; a conflicting student is skipped with explanation.
