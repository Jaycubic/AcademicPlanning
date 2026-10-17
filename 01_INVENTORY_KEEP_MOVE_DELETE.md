# Inventory — Keep / Move / Delete

Paths are relative to `Code/src` (frontend) and `server` (backend). "Verify" = run the grep rule from the README before deleting; the list is from the uploaded code, but only the grep proves a file is unused.

## A. Frontend

### A1. Pages
| File | Action | Note |
|---|---|---|
| `pages/planning/PlanningWorkflow.jsx` | **REWRITE** → `PlanningCockpit.jsx` | new route shell (U2) |
| `pages/planning/PlanningConsole.jsx` | **DELETE** (U6) | after tabs relocated (U3, U5) |
| `pages/planning/PlanningEntryRedirect.jsx`, `PlanningHome.jsx` | **DELETE** | replaced by cockpit index route |
| `pages/planning/PlanningGrid.jsx` | **MOVE** body → `components/planning/grid/GridWorkspace.jsx`, delete page | U5 |
| `pages/planning/FacultyAssignment.jsx` | **MOVE** body → `components/planning/workspace/FacultyWorkspace.jsx`, delete page | U5 |
| `pages/planning/DeanReview.jsx` | **MOVE** body → `components/planning/review/ReviewWorkspace.jsx`, delete page | U5 |
| `pages/planning/ReportsExport.jsx` | **MOVE** body → `components/planning/reports/ReportsWorkspace.jsx`, delete page | U5 |
| `pages/AnnexureStudent.jsx` | **DELETE** | replaced by Allocation stage |
| `pages/Annexure.jsx`, `NegativeCourses.jsx`, `FoundationCorePlanning.jsx`, `StudentsMajorMinor.jsx` | **KEEP** | source-data editors under *Academic References* |
| `pages/planning/workflow/stages/*.jsx` (9) | **KEEP/REWORK** | U3–U5 |

### A2. Components
| Path | Action |
|---|---|
| `components/planning/console/LifecycleBar, PipelineTab, PreflightCard, DemandCard, CopyForwardCard, CopyForwardModal, DirectGenerateCard, SectioningCard, ValidateCard, CreateCycleModal` | **DELETE** (U6). Replace CreateCycleModal by `workflow/NewCycleDialog.jsx` (U2). Verify `SectioningPreviewTable` before deleting: if the grid's re-split flow uses it, **MOVE** to `components/planning/grid/` |
| `components/planning/console/SettingsTab` | **MOVE** → `workflow/setup/CycleDefaultsSection.jsx` (U3) |
| `components/planning/console/PoliciesTab` | **DELETE** if `CapacityStage` already edits `plan_course_policy` (U4 verifies), else **MOVE** its form into Capacity |
| `components/planning/console/SectionIdRulesTab` | **MOVE** → `workflow/sectioning/SectionIdRulesPanel.jsx` (U5) |
| `components/planning/console/OwnershipTab`, `OwnersTab`, `OwnershipCandidates`, `MapNameDialog` | **MOVE** → `components/planning/workspace/owners/*` (U5) |
| `components/planning/console/ImportTab` | **MOVE** → `workflow/setup/BaselineImportSection.jsx` (U3) |
| `components/planning/guide/*` (JourneyRoadmap, JourneyStep, StartPlanningWizard, NextStepBanner, NextStepCard, RoleCards, AllocationHandoff, PipelineRunPanel, CycleExplainer, CycleFactsCard, StaleDataAlert) | **DELETE** (U6) |
| `components/planning/guide/HelpButton, HelpDrawer, InfoTip` | **REPLACE** by the one-line stage purpose + collapsible "How this stage works" in `StageHeader`; delete (U2/U6). `PageShell` currently imports `HelpButton` — remove that import in U2 |
| `components/annexureStudentCourses/*` (StatsBar, StatBreakdownCard, PopulationCriteriaModal, StudentsTable, CourseEditModal, ContextMenu, StudentDetailModal, ActiveFilterChips) | **DELETE** (U6) **after U1 moves** `constants.js` and `FilterDrawer.jsx` (two surviving files import them) |
| `components/planning/PageShell.jsx` | **SLIM** (U2): keep engine-health banner; drop CycleSwitcher/HelpButton |
| `components/planning/CycleSwitcher.jsx` | **KEEP**, used by new CycleBar |
| `components/planning/workflow/*` (StageRail, StageHeader, StageGateBanner, StatsRow, ExportMenu, ReasonDialog, *StatsRow) | **KEEP/REWORK** (U2) |

### A3. Services & hooks
| Path | Action |
|---|---|
| `services/annexureStudentCoursesService.js` | **DELETE** (U6) |
| `services/planning/guideService.js`, `hooks/planning/useStartContext.js`, `useReadiness.js` | **DELETE** (U6); Setup stage has its own `setupService` readiness |
| `services/planning/generationService.js`, `workflowService.js`, `pipelineService.js` | **TRIM**: keep only calls that surviving screens use (`engineHealth`, sectioning preview/apply for the grid re-split, generate, validate, submissions, lock). Delete preflight/demand/copy-forward/direct-generate/transition methods |
| `services/planning/mock.js`, `__fixtures__/readiness_*.json` | **DELETE** if unreferenced |
| `constants/navigation.js` | **EDIT** (U2) |

## B. Backend

| Path | Action |
|---|---|
| `routes/annexureStudentCoursesRoutes.js`, `controllers/annexureStudentCoursesController.js`, `…StatsController.js`, `…StudentsController.js`, `models/AnnexureStudentCourses.js`, `models/Criteria.js`, `utils/annexureStudentCoursesQueryBuilder.js`, `service/cacheAnnexureStudentCourses.js`, the `populate annexurestudentcourses` queue, mount in `app.js` (line ~227), refs in `scripts/refactor_redis.js` | **DELETE** (U7) |
| `routes/planningGuideRoutes.js`, `controllers/planning/guideController.js`, `service/planning/guide/*` | **DELETE** (U7). `startCycle` logic moves into `cycleController.createCycle` (U2/U7) |
| `controllers/planning/pipelineController.js` + `routes/planningPipelineRoutes.js` | **TRIM** (U7): delete preflight / demand / copy-forward / direct-generate routes; keep engine health, sectioning preview/apply, validate, xlsx import (used by surviving UI) |
| `service/planning/demandService.js`, `preflightService.js` (v1 parts), `copyForwardService.js` | **DELETE/TRIM** (U7) — verify `generation/copyForwardBuilder.js` is what generation uses before deleting `copyForwardService.js` |
| Every `workflow_version` branch | **REMOVE** the v1 side: `pipelineController:66`, `generationController:122,137`, `cycleController:100,150`, `preflightService:22`, `planPersister:51,120`, `inputLoader:62` (delete legacy SQL at ~110–140), `orchestrator:110`, `demandService:48,132`, `workflow/stageGuard:29,91`, `guide/*` |
| `routes/planningWorkflowRoutes.js` (submissions) | **KEEP** (faculty/dean flows) |
| `cycleController.transitionCycle` / `cycle.status` | **KEEP** (still gates faculty entry & lock); stage machine derives Sectioning/Faculty/Final from it |
| `models/planning/*` v2 models, `plan_course_policy`, `plan_section_id_rule`, `plan_course_owner`, `plan_*_alias`, `plan_feedback_index`, `plan_submission`, `plan_audit_log` | **KEEP** |

## C. Database
| Object | Action |
|---|---|
| `app.annexurestudentcourses` (~44k rows) | export → move to schema `legacy_archive` (U8) → later `DROP` |
| `app.criteria` | same |
| `plan_cycle.workflow_version` column | keep until U7 is deployed; then optional `DROP COLUMN` (U8, last step) |
| All `plan_*` tables | **KEEP** (all are used by the workflow) |
| `app.annexure`, `negative_prerequisites`, `studentsmajorminor`, `foundation_*`, `sync_metadata` | **KEEP** (source/reference data; audit uses them) |
