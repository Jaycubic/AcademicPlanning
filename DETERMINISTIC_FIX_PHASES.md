# Deterministic Planning Engine — Phased Fix Plan (AY 2027-28)

**Audience:** the coding agent (Antigravity). Repo root `/AcademicPlanning`. Each phase lists the exact files, the change, tests and a pass condition. Do the phases in order; re-run acceptance after each one:
`node server/scripts/planning/runGenerationAcceptance.js --cycle 6 --golden 2027-28`

## Evidence summary (what is actually wrong)
Server diagnostic on cycle 6: the ledger holds **only UGLE2024 and UGLE2025**. The cycle holds **only `DEMAND` offerings: 383 offerings, 829 sections, zero `COPY_FORWARD`**. (An earlier guess that the ledger was empty was wrong.)

| # | Defect | Evidence | Effect |
|---|---|---|---|
| D1 | Copy-forward yields 0 offerings (first-year, PG, MSC, PHD, PGPEI) | no `COPY_FORWARD` rows in cycle | 924 of 1799 golden rows missing |
| D2 | Even if copied, copied sections would be wiped: `sectioningPayload.js` sends every offering with `demand_count = offering.demandCount \|\| 0`; Rust `compute_sections` returns `[]` for 0; `applySectioningResult.js` replaces all sections | code read | latent, fix with D1 |
| D3 | Ledger is a curriculum **entitlement** (every student × every Annexure course in their major/minor area), not real enrolment, so sections are over-generated | replicated from your workbook: all-demand rule gives 698 sections on 339 matched offerings vs golden 476 (+47%, exact match 66%) | 829 sections for 383 offerings vs golden 537 sections for UGLE2024/25 |
| D4 | No ledger rows for UGLE2026 (853 students, only 7 with a major; golden has 284 rows), BDES, PGB/PGC/MSC 2026 | diagnostic table 2; workbook student master | 0 sections for those |
| D5 | `buildSectionPrefix` is a simplified placeholder; wrong prefixes for BDES, MSC, PHD, PGPEI | golden uses `UGSEM` for BDES, `MSCSEM`, `PHDSEM`, `PGPEIT`, `PGTERM` | section IDs mismatch |
| D6 | Generation reports PASS when demand batches have no ledger rows or copy-forward found no source | cycle status FACULTY_ENTRY despite 46% of sections | silent failure |
| D7 | Area names don't join: `BUSINESS ANALYTICS & AI` vs `BUSINESS ANALYTICS AND AI` in the exact-match populate join | workbook minors vs Annexure areas | minor demand silently lost |

Numbers in D3 and the Phase 3 calibration come from replicating the ledger from the workbook (41,865 rows vs 44,033 in your DB), so treat them as close, not exact. Re-fit on the DB.

---
## Phase 0 — Verify on the server (read-only, no code)
Extend `server/scripts/planning/diagnoseDemandLedger.js` (already created) with these queries and paste the output back:
1. `SELECT id, academic_year, prior_cycle_id, status, is_baseline FROM app.plan_cycle ORDER BY id;`
2. `SELECT cycle_id, source, status, COUNT(*) FROM app.plan_offering GROUP BY 1,2,3 ORDER BY 1,2,3;` (is there a 2026-27 cycle with ACTIVE offerings?)
3. `SELECT batch, COUNT(*) FROM app.studentsmajorminor GROUP BY 1 ORDER BY 1;` and the count with non-empty `major` per batch (does BDES exist, how many UGLE2026 have majors).
4. `SELECT * FROM app.criteria ORDER BY academic_year;` (the populate job filters by enabled criteria).

**Branch on result:** if cycle 6 has `prior_cycle_id = NULL` or the prior cycle has no ACTIVE offerings, Phase 1A applies. If the prior cycle exists and is populated, the bug is inside `copyForwardBuilder` (Phase 1B).

## Phase 1 — Copy-forward must produce and keep sections (D1, D2)
**1A. Link the prior cycle.** `server/controllers/planning/cycleController.js` (`createCycle`, line ~93/129) and `guideController.js` (~49): when `prior_cycle_id` is absent, auto-suggest the latest cycle (by AY start) with ACTIVE offerings, and surface it in the response. For cycle 6 set it with `UPDATE app.plan_cycle SET prior_cycle_id = <2026-27 cycle id> WHERE id = 6;`. If no 2026-27 cycle exists in the DB, import it first (existing xlsx import path: `service/planning/__tests__/xlsxImport.test.js` area / `copyForwardService.js` `FOUNDATION_CORE_PLANNING` source) from `Academic Planning - AY 2026-27.xlsx`, then set it as baseline.

**1B. `server/service/planning/generation/inputLoader.js` `loadPriorCycleInputs`.** Currently filters `status: 'ACTIVE'` on offerings and sections. Log counts and push a context warning if the prior cycle exists but returns 0 offerings.

**1C. Do not send copy-forward offerings to Rust, and do not overwrite their sections.**
- `server/service/planning/generation/sectioningPayload.js` `buildSectioningPayload`: build `offerings` only from `plan.offerings.filter(o => o.source === 'DEMAND' || o.sectionsFromDemand)`.
- `server/service/planning/generation/applySectioningResult.js`: iterate `plan.offerings`; if `offering.source === 'COPY_FORWARD'` (or the offering was not in the payload) **return it unchanged**, and compute the "missing output" / "extra output" checks only against the payload keys.
- `planningGenerationOrchestrator.js` ~line 133: pass the filtered plan so the key checks stay consistent.
- Tests: add to `__tests__/` a case with one DEMAND and one COPY_FORWARD offering, assert the copied sections survive with `faculty = []`.

**1D. Copy-forward growth is a known gap.** Golden `UGLE2027/BDES2027` has 655 rows vs 542 copied (+113); `PGB2027` 64 vs 85-71 etc. Do not try to fix in code; list in the acceptance diff (Phase 6) as "planner additions".

**Pass condition:** cycle has `COPY_FORWARD` offerings > 0 and total sections ≈ 829 + ~880 before Phase 3 trims demand sections.

## Phase 2 — Fail loudly (D6)
- `generation/demandBuilder.js` `buildDemandOfferings`: after aggregation, compute the set of demand-cohort batches present in `annexureRows` for the target AY but absent from the ledger, and push a context warning `DEMAND_LEDGER_MISSING_FOR_BATCH` per batch (with student count from `studentsmajorminor` if cheap).
- `generation/copyForwardBuilder.js`: the `COPY_FORWARD_NO_SOURCE` warning exists; make it a **blocking** error when `config.generation.requirePriorCycle !== false`.
- `service/planning/preflightService.js` `runPreflight`: add blocker `DEMAND_BATCH_NO_LEDGER` and `PRIOR_CYCLE_EMPTY`; make `generationController.js` (line ~101) call preflight and refuse to generate on blockers unless `force=true` is passed.
- `scripts/planning/runGenerationAcceptance.js`: add a row "Source mix" (DEMAND / COPY_FORWARD / FALLBACK counts) so a silent empty source cannot pass.

## Phase 3 — Calibrate demand → sections (D3)
The Rust sectioner is correct; the **input number** is wrong. Add an *effective section demand* and keep `demandCount` as the raw entitlement for display.
- `generation/inputLoader.js` `loadDemandInputs` SQL: add `COUNT(DISTINCT s.student_id) FILTER (WHERE s.source_type='MINOR' AND NOT EXISTS (SELECT 1 FROM app.annexurestudentcourses m WHERE m.student_id=s.student_id AND m.academic_year=s.academic_year AND m.batch=s.batch AND m.semester=s.semester AND m.course_code=s.course_code AND m.source_type IN ('MAJOR','SECONDARY_MAJOR'))) AS minor_only_demand` and `mode() WITHIN GROUP (ORDER BY s.attribute) AS attribute`.
- `generation/demandBuilder.js` `aggregateDemand` + `buildDemandOfferings`: compute
  `sectionDemand = Math.round((majorDemand + secondaryMajorDemand + minorK * minorOnlyDemand) * uptake(attribute))`
  and put it on the IR as `sectionDemand`.
- `generation/sectioningPayload.js`: `demand_count: offering.sectionDemand ?? offering.demandCount`.
- `service/planning/planningConfig.js` DEFAULT_CONFIG: add `generation.demandCalibration = { minorK: 0.25, uptake: { Core: 0.9, Elective: 0.5, default: 0.7 } }`; validate in `validateConfig`. Never hard-code; the values must be editable per cycle.

**Evidence (fit on UGLE2024/25, 339 offerings in common with golden, in-sample, 3 parameters):**
| Rule | Exact section match | MAE | Total sections bias |
|---|---|---|---|
| Current: all entitlement | 66% | 0.77 | +222 |
| Major only | 76% | 0.44 | +31 |
| Calibrated (above defaults) | 78% | 0.31 | -16 |

This is fitted to the golden, so it is **not** a held-out result. Validate it on the next cycle (or by fitting on 2026-27 plan vs its own ledger if you have that ledger archived) before trusting the exact values. Unit tests: `demandBuilder.test.js` with fixtures for major-only, minor-only and mixed students.

## Phase 4 — Section ID prefixes and letters (D5)
- `generation/sectioningPayload.js` `buildSectionPrefix`: replace the placeholder with a lookup using `PlanSectionIdRule` rows (the `seedSectionIdRules.js` script exists; check it was run). Required results from the golden:
  | Batch family | Semester kind | Prefix |
  |---|---|---|
  | UGLE, BDES | Sem | `UGSEM<n>` |
  | UGLE, UGLE/BDES first year | Term | `UGTERM<n>` |
  | PGB, PGC | Term | `PGTERM<n>` |
  | PGPEI | Term | `PGPEIT<n>` |
  | MSC | Sem | `MSCSEM<n>` |
  | PHD | Sem | `PHDSEM<n>` |
  Note the current code gives `BDES20…`, `MSC202…` and `PGTERM` for PGPEI. The prefix must include the semester number; check Rust `build_section_id` / `section_id_v2.rs` and the vectors in `tests/fixtures/` rather than assuming.
- Letter rule from the golden: single-section offerings carry no letter in ~89% (781 vs 96); multi-section offerings carry letters. Implement "letter only if section count > 1" as a rule in Rust `compute_sections` (and its test vectors in `tests/section_id_vectors.rs`); the 11% exceptions are planner edits.

## Phase 5 — Cohorts without a ledger (D4, D7)
- **Ledger-less demand cohorts (UGLE2026, BDES2026):** add `service/planning/generation/annexureFallbackDemand.js` (already written, `/mnt/user-data/outputs/apex_v6/`) and call it in `buildDemandOfferings` right after `aggregateDemand`: append `items`, push `warnings`. It seeds from the target-AY Annexure and sets proxy demand = prior-year section count of the same course × capacity (copy-prior-count had MAE 0.30 sections in testing). Mark offerings `source='DEMAND'`, `demand_basis='ANNEXURE_PROXY'` (add a nullable column or JSON field) so the UI flags them. Annexure precision for UGLE2026 is 92% (123 of 133 rows are in the golden).
- **Area alias normalization (D7):** `controllers/annexureStudentCoursesController.js` populate SQL (lines ~134-154) joins `TRIM(UPPER(a.area)) = TRIM(UPPER(s.major))`. Normalize both sides (`REPLACE(UPPER(x),' & ',' AND ')`, collapse spaces) or add an alias table; re-run populate for AY 2027-28.
- **Data issue, not code:** only 7 of 853 UGLE2026 students have a major in the workbook; majors cannot be allocated until declared. Confirm the DB matches (Phase 0 query 3). Also check why BDES2024/2025 rows are absent from the DB ledger although the workbook has 34/43 BDES students with major "Experience Design".

## Phase 6 — Row-level acceptance diff
`runGenerationAcceptance.js` only shows totals. Add `--diff <file>` writing a CSV of golden-vs-generated by `(batch, semester, course_code)` with columns `in_golden, in_generated, golden_sections, generated_sections, source` and a per-batch summary. This is what makes the remaining gap explainable (planner additions vs real defects). Golden fixture: `service/planning/reports/__fixtures__/golden_2027_28.json`.

## Expected result and what will still fail
- After Phases 1-5: offerings and sections should land within roughly 10-15% of golden. Exact parity will not be reached: ~21% of golden offerings appear in neither last year's plan nor the Annexure (planner additions), and first-year volume grew +113 rows.
- `School summary`, `Department summary`, `Faculty sufficiency` and `Section distribution` compare per-department figures; they will keep failing until offerings resolve to the right department/school (ownership) and faculty data is loaded. Treat those after Phase 6 using the diff, not before.
- Possibly lower the acceptance rule for counts to a tolerance band (e.g. ±5%) and keep exact match only for IDs/prefixes.

## Do-not-do list
Don't change the Rust sizing formula (it is correct); don't send copy-forward offerings through demand sectioning; don't invent demand for cohorts with real ledger data; don't tune the Phase 3 constants repeatedly against the same golden.
