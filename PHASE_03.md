> **Before you start:** read `00_README_START_HERE.md` (rules R1–R6, assumptions A1–A5, architecture). SQL for this project is in `../WORKFLOW_MIGRATIONS.sql`.
> [← PHASE_02.md](PHASE_02.md) · [PHASE_04.md →](PHASE_04.md)

# Phase 3 — SETUP stage (scope, rules config, data readiness)
**Goal:** the admin chooses the criteria for the cycle and sees whether the data can support allocation.
**Backend (create)** `server/service/planning/workflow/setupService.js`, `controllers/planning/setupController.js`, routes under `/cycles/:id/setup`:
- `GET /setup` → `{ scope, attributeRules, prior_cycle, readiness }`; `PUT /setup` → saves into `plan_cycle.config.allocation` (validate in `planningConfig.validateConfig`; add defaults to `DEFAULT_CONFIG`):
  `allocation: { batches: [..], academicYear, attributeRules: { mandatory:[Core,Capstone,Foundation Core], elective:[Elective,Liberal Education,Value Added Courses,Experiential Learning] }, batchWideCategories:[any category not Major/Minor], excludeCompleted:true, minTermCredits:{ UG:null, PG:null } }`.
- Scope source: distinct `batch` of `app.annexure` for `annexure_academic_year` joined to `app.batch_academic_years`. Batches with students but no Annexure rows, and Annexure batches with no students, are listed (not silently dropped).
- **Readiness checks** (each `{code, severity, count, sample[]}`): Annexure rows exist for AY; students per batch (`studentsmajorminor`); students with no major per batch (A3); Annexure `area` values with no matching student major/minor (alias problem, e.g. "Business Analytics & AI" vs "and AI": implement `normalizeAreaName()` = upper, `&`→`AND`, collapse spaces, in `service/planning/normalizers.js` and use it everywhere in P6); negative-rule rows whose `course_code` is not in Annexure; prior cycle present.
- Export sheets: Scope, Readiness findings, Students-per-batch.
**Frontend:** `SetupStage.jsx` — batch checkboxes (default all in scope), attribute-rule editor (two chip lists, drag between), toggles, readiness list with severity chips (blockers vs warnings), **Complete stage** disabled while blockers exist. No stat-card wall; one summary line.
**Tests:** `normalizeAreaName`, readiness pure functions, config validation.
**Handover:** none.
**Done when:** completing SETUP writes `config.allocation`; readiness flags the 7-of-853 undeclared case on UGLE2026 style data.
