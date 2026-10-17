> Read `../00_README_START_HERE.md` first. The SQL is in `../UI_CLEANUP.sql`; the **user** runs it. The IDE only reviews/edit the file.

# U8 — Database clean-up, cycle migration, QA and rollout
**Order matters.** Steps A → (deploy U1–U6) → (user OK) → deploy U7 → B → C.

## Step A — Migrate v1 cycles to the workflow (before U7)
`UI_CLEANUP.sql` block A:
- records the cycles being migrated in `legacy_archive.migrated_cycles`;
- sets `workflow_version = 2`;
- for cycles that already have offerings, marks **Setup → Capacity** `COMPLETED` with note "Migrated from v1" so they open at Sectioning/Faculty; cycles still in `DRAFT` stay `NOT_STARTED`.
Result for cycle 6: opens in the cockpit at *Faculty*, all faculty-entry data intact; Allocation/Review/Electives/Capacity screens are empty but marked completed (read-only history).

## Step B — Archive the legacy ledger (after U7 is live)
Block B moves `app.annexurestudentcourses` and `app.criteria` into schema `legacy_archive` (no data loss; reversible with `ALTER TABLE … SET SCHEMA app`). It first prints dependent views/functions — the user must see **zero rows** before continuing. A `pg_dump` command for both tables is included as a comment; run it first.

## Step C — Final drop (suggest ≥ 2 weeks after step B)
Block C: `DROP SCHEMA legacy_archive CASCADE` and `ALTER TABLE app.plan_cycle DROP COLUMN workflow_version`. After this, remove the `workflow_version` attribute from `models/planning/PlanCycle.js` and any remaining reads (IDE task, separate commit).

## QA checklist (user walks through on a staging copy; IDE writes it as `docs/PLANNING_UAT.md`)
1. Sidebar shows one *Academic Planning* item; old URLs land in the cockpit.
2. New cycle → Setup readiness → Complete → Cross-listing review/add/remove → Agree.
3. Allocation: **no stats cards**; run completes; Core rows locked; electives only *Eligible*.
4. Course Review: stats row + batch totals; dropping an elective excludes it from totals; Core drop is rejected.
5. Electives: import `ElectivesSelection` tab (matched/unmatched grouping), force-allocate a group with a conflict skipped.
6. Capacity: edit capacity → sections update → reconcile → Freeze demand.
7. Sectioning: Run sectioning, edit a section in the grid, Validate.
8. Faculty: HOD login sees only Faculty/Review for own department; submit; admin sees Submissions.
9. Final: Dean approves; Lock; export.
10. Every stage **Export** opens in Excel with an Info sheet.
11. Cycle 6 opens at Faculty with its data.
12. Removed endpoints return 404 and nothing in the UI calls them (browser network tab clean).

## Rollout
1. Backup database. 2. Deploy U1–U6 (frontend + redirects). 3. Run step A. 4. UAT on cycle 6 + a fresh test cycle. 5. Deploy U7. 6. Run step B. 7. Monitor two weeks. 8. Run step C.
**Rollback:** U1–U6 are frontend-only (redeploy previous build). Step B is reversible by moving tables back; step A can be reverted with the recorded `migrated_cycles` list (`UPDATE … SET workflow_version = 1`) before U7 is deployed.
