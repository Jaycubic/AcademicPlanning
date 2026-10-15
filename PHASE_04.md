> **Before you start:** read `00_README_START_HERE.md` (rules R1–R6, assumptions A1–A5, architecture). SQL for this project is in `../WORKFLOW_MIGRATIONS.sql`.
> [← PHASE_03.md](PHASE_03.md) · [PHASE_05.md →](PHASE_05.md)

# Phase 4 — Negative cross-listing: rule library, snapshot, sheet import
**Goal:** a pure, well-tested conflict engine plus the cycle-scoped rule set.
**Backend (create)**
- `server/service/planning/crosslist/ruleParser.js` (pure): `parseConflictCodes(text)` splits on `,` `/` `;`, trims, upper-cases, de-dupes, fixes the known `S0CY281→SOCY281` typo (mirror `scripts/fixNegativePrereqTypo.js`).
- `server/service/planning/crosslist/conflictIndex.js` (pure): `buildIndex(rules)` → `Map<courseCode, Set<conflictingCode>>` per scope; `appliesToStudent(rule, {batch, major, secondaryMajor, minor})` implementing R4; `findConflicts(studentCourseCodes, index)` → `[[a,b],…]`; `explain(rule)`. Unit-test with: forward/reverse pairs, blank major/minor = batch-wide, secondary major, typo fix, replacement↔replacement not paired.
- `server/service/planning/crosslist/crosslistService.js`:
  - `snapshotFromMaster(cycleId, scopeBatches, user)` copies `app.negative_prerequisites` rows for the batches in scope into `plan_cross_listing_rule` (`source='MASTER'`, `master_rule_id`); idempotent (upsert on the unique index; never overwrites rows edited by admin — track via `updated_by IS NOT NULL`).
  - `listRules(cycleId, filters)`, `createRule`, `updateRule`, `setStatus(ACTIVE|DISABLED|REMOVED)`, `bulkSetStatus`; each calls `stageGuard.assertEditable(cycleId,'CROSSLIST')`, `bumpVersion`, audit.
  - `impactPreview(cycleId, ruleDraft)` → students matching scope (from `studentsmajorminor`) and how many currently hold both courses in the prior-cycle's plan/ledger (informational).
  - `pullFreshMaster(cycleId)` → calls existing `importNegativeCourseData()` (Google sheet "NegativeCrossListing") then re-diffs master vs snapshot and returns `{added, changed, removedInMaster}` for admin review; **does not auto-apply**.
- `controllers/planning/crosslistController.js` + `routes/planningCrosslistRoutes.js` (mounted in `app.js`): `GET/POST /cycles/:id/crosslist/rules`, `PATCH /…/rules/:ruleId`, `POST /…/rules/bulk-status`, `POST /…/snapshot`, `POST /…/pull-master`, `POST /…/impact`.
- Register export: sheets *Active rules*, *Disabled/Removed*, *Changes vs master*.
**Do not modify** `negativeCourseController.js` / `NegativeCourses.jsx` (master editor stays); the cycle copy is the planning truth.
**Tests:** all `ruleParser`/`conflictIndex` cases above; service tests with a fake repo for guard + idempotent snapshot.
**Handover:** none (tables from Phase 1).
**Done when:** `snapshotFromMaster` twice yields the same rows; admin edits survive a second snapshot.
