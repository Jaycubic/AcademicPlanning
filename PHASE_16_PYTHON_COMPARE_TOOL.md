# PHASE 16 — Offline Python Compare Tool (`tools/plan_compare`)

**Owner:** Member B  **Needs:** P15 (Excel code moved out of the product)  **Effort:** 1 day (integration), the tool already exists
**Why:** Excel is no longer part of the product (P15). We still need *engineers* to be able to check, offline, that the automated plan is sensible compared with the manual plan. That job moves to a **separate Python tool**, run from a laptop. Users never see it; the application never imports it.

## 1. What is delivered (already written and tested by the architect)
`tools/plan_compare/` — put it at the **repository root next to** `Code/` and `server/` (not inside either; not deployed).
```
tools/plan_compare/
  README.md  requirements.txt
  plan_compare/{cli,compare,golden,load_excel,load_db,normalize,report}.py  __main__.py
  tests/test_plan_compare.py          (7 tests)
```
**Verified before hand-over (on the real AY 2027-28 workbook):**
- `--selfcheck` → **7/7**: sections 1,799 · credits 4,537 · unique courses 909 · unique credits 2,420 · rows without Section ID 107 · faculty required 383 · distinct primary names **315** (after trimming; 314 without TBD).
  > ⚠ Earlier docs said 318. That number counted three names that differ only by trailing spaces. It is corrected to **315** in the tool and the docs.
- Self-compare of the workbook with itself → **1,159 keys, all SAME**.
- Deliberately damaged copy (deleted a course, changed a capacity, changed a department on a *later* section row, renamed a section ID, added a new course) → **all 5 detected** (this exposed and fixed a bug: owner/attribute must be compared across all rows of an offering, not just the first).
- 7 unit tests pass.

## 2. Tasks for the team
1. **Copy the folder** into the repo and commit. Add `tools/plan_compare/.gitignore` with `.venv/`, `out/`, `__pycache__/`.
2. **Run the 3 commands** in `README.md` on a dev machine and paste the output in the PR: `--selfcheck`, self-compare (manual vs itself), and a real comparison (**system export vs manual**).
3. **DB mode (`--db-url`)** was written but **not run against a live database**. Run it once against the dev DB; if a column name differs from `app.plan_section / plan_offering / plan_cycle / plan_section_faculty / faculty`, fix `load_db.py` SQL and add a note to the README. It opens a **read-only session** (`conn.set_session(readonly=True)`) — keep it that way.
4. **Wire into CI (optional):** a nightly/PR job that exports the system plan for the current cycle and runs `python -m plan_compare ... --max-only-in-system 0` (exit code 2 on regression). Use the manual workbook stored outside the repo (it contains faculty names).
5. **Do not** add this tool to the `Code/` or `server/` package.json, Docker image or deployment.
6. **Delete `tools/legacy_excel/`** (created in P15) after step 2 is signed off by the architect.

## 3. How to read the report (also explain to the client)
- `report.md` → totals side by side + counts per difference type + counts per **kind of batch** (first-year · postgraduate · demand-driven).
- **Expected differences** (not bugs): faculty-related columns (the engine does not pick faculty); sections the manual plan merged by hand; capacities typed by hand (e.g. `"30 - 50"` is read as 50); classes the planners added/removed by judgement.
- **Investigate** when: many `ONLY_IN_MANUAL` for *demand-driven* batches (check Major/Minor/Annexure data), many `OWNER_DIFF` (Annexure department text vs master; Phase 13), `SECTION_COUNT_DIFF` clustered on one capacity (policy/default size; Phase 14).
- `hint` column gives the first thing to check per row.

## 4. Acceptance
- [ ] `python -m plan_compare --manual <workbook> --selfcheck` → 7/7 on every developer machine.
- [ ] A real **system export vs manual** report is attached to the PR and reviewed by the architect.
- [ ] DB mode run once (or explicitly marked "not supported" in the README with the reason).
- [ ] Nothing under `Code/` or `server/` references `plan_compare` or imports Python.
- [ ] `tools/legacy_excel/` removed.
