# FIX PLAN — Stitching the Planning Engine Together (Phases 12–16)

> **Context.** Phases 1–11 were implemented by different engineers without end-to-end testing. This plan fixes the integration bugs and applies four **product decisions** you made after seeing the first build. Give each Phase doc to Antigravity as-is. **Rust service port is `8078`** everywhere (docs already corrected).

## 1. What was audited (and what was not)
I diffed the **uploaded implemented code** (`Code.zip`, `server.zip`) and read the schema dump (`AcademicPlanning.sql`).
- ✅ **Verified by diff:** every frontend `services/planning/*` URL against every `routes/planning*Routes.js` route; legacy lookup URLs against `app.js`; the owner-resolution and demand path; where Excel/baseline/parity code is referenced; the port.
- ⚠ **Not verifiable from the uploads (do not assume):**
  - `AcademicPlanning.sql` is **schema only — zero data rows** (no `COPY`/`INSERT`). I therefore **could not confirm** how cleanly `annexure.area/department` resolve to the `department`/`school` tables. Phase 13 contains the **coverage SQL** the team must run first; its result decides how many courses need manual attention.
  - The Rust crate (`rust-planning-service`) was **not in the zip**; Phase 14's Rust changes are written against my P3 spec. If the team's crate differs, adapt file names but keep the contracts.
  - I did not read every UI file. Phase 12 adds an automated contract test + smoke script precisely so remaining mismatches are found by machine, not by you.

## 2. Bugs found (evidence)

| # | Bug | Evidence | Fixed in |
|---|---|---|---|
| B1 | **"Calculate demand → Request failed with status code 404"** | FE `pipelineService` calls `POST /cycles/:id/demand`; backend only has `POST /cycles/:id/demand/run` | P12 |
| B2 | Same class of 404 on **preflight, copy-forward, XLSX import, sectioning preview** | FE: `/preflight`, `/copy-forward`, `/cycles/import`, `/section-preview`. BE: `/demand/preflight`, `/copy-forward/run`, `/import/xlsx`, `/sections/preview` | P12 |
| B3 | Course-owner edit fails | FE `PATCH /course-owners/:code`; BE only `PUT` | P12 (and replaced by P13) |
| B4 | Faculty alias lookup fails | FE `GET /faculty/:id/aliases`; BE `GET /faculty/aliases?faculty_id=` | P12 |
| B5 | **School / Department / Area dropdowns 404** | `lookupService` calls `/api/schools`, `/api/departments`, `/api/areas`; real routes are singular `/api/school`, `/api/department`, `/api/area` (and their payloads use `description`, not `name`) | P12 |
| B6 | **Wrong Rust port** | `cycleController.js:305` hard-codes `http://127.0.0.1:8088`; proxy defaults to 8078 | P12 |
| B7 | Errors are unreadable ("Demand run failed / Request failed with status code 404") | generic message shown instead of server `code/message` | P12 |
| B8 | **Course Owners require Excel** | `plan_course_owner` is seeded from the Excel (`seedCourseOwnersFromXlsx.js`) and is **step 1** of the resolver; the Annexure is only a weak step 3 (my original P2 design flaw) | P13 |
| B9 | Sectioning is rigid (two presets + capacity) | `SettingsTab` radio `FILL_THEN_REBALANCE | EVEN` | P14 |
| B10 | **Excel dependency is visible in the product** (Import tab, Parity tab, "Excel copy" tags, golden checks) | 31 FE files and 20 BE files reference baseline/parity/import | P15 |

## 3. Product decisions this plan implements
1. **Annexure is the source of truth for ownership** (department → school derived via master tables). No Excel seeding. Admin only handles *exceptions*.
2. **Flexible sectioning:** keep the calculation rules, but give planners a **Split Designer** — linked sliders and draggable dividers — so 111 students can become 37 + 37 + 37, or 300 can become 9 × ~33, mathematically guaranteed to sum to the demand.
3. **Excel is not part of the product.** No Excel upload in Console, no Parity/golden UI, no "Excel copy" years. The **only** Excel intake is a **one-time First-Year plan seed**, placed in *Planning References → Foundation Core Records*. After the first locked cycle, copy-forward uses the system's own prior cycle.
4. **Comparison against Excel becomes an offline Python tool** (`tools/plan_compare/`), run by engineers, invisible to users.

## 4. Order, owners, dependencies

| Order | Phase | Doc | Owner | Depends on | Est. |
|---|---|---|---|---|---|
| 1 | **P12** Stabilization & contract alignment | `PHASE_12_STABILIZATION_AND_CONTRACTS.md` | **Member A** (+ C pairs on FE edits) | — (**do first, merge alone**) | 1 day |
| 2a | **P13** Ownership from Annexure | `PHASE_13_OWNERSHIP_FROM_ANNEXURE.md` | Member B (BE) + C (UI tab) | P12 | 2 days |
| 2b | **P14** Flexible sectioning & Split Designer | `PHASE_14_FLEXIBLE_SECTIONING_SPLIT_DESIGNER.md` | Member A (Rust+BE) + C (UI) | P12 | 3 days |
| 3 | **P15** Remove Excel from the product + Year-1 seed | `PHASE_15_REMOVE_EXCEL_AND_YEAR1_SEED.md` | Member C (UI) + B (BE) | P12 (P13 recommended) | 2 days |
| 4 | **P16** Offline Python compare tool | `PHASE_16_PYTHON_COMPARE_TOOL.md` | Member B | P15 (code removed/moved) | 1–2 days |

P13 and P14 are independent and can run in parallel after P12. **Nobody merges anything but P12 until P12's contract test is green.**

## 5. Rules for every fix PR (so this does not repeat)
1. **Each phase ends with a runnable verification** (listed in the doc). The author pastes the output into the PR. No output → no merge.
2. **`npm run test:planning:contract`** (added in P12) must pass on every PR touching `src/services/planning/*` or `server/routes/planning*`.
3. **`node server/scripts/planning/smoke.js`** (added in P12) must pass against a dev DB before merge.
4. One engineer **owns** each file list; changes to someone else's file need a note in the PR.
5. No new dependencies without writing it in the PR (only Chakra range slider, which is already in Chakra v2, is needed here).
