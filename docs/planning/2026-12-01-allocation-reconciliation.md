# Allocation vs the manual Excel plans (AY 2026-27, 2027-28)

Row-level evidence: `docs/planning/reconciliation/core-allocation-vs-excel-<AY>.csv`. Every Excel core offering
(batch, semester, course) has the system's core headcount, the sections that headcount needs at that offering's own Excel
section capacity, a verdict and the reason.

## Why the Course Review headcounts looked wrong

1. **Stale allocation.** Cycle 24 (2026-27) was last allocated on 2 Nov 2026. Students declared majors and minors after
   that (the MjMnImport feed), so whole core courses had 0-2 students. Re-running allocation on the clone: exact matches
   went 133 -> 166 (+26 within one section), "no allocation at all" 60 -> 34. **Re-run Allocation after every
   major/minor import.**
2. **Tagged electives were not counted.** The headcount view only counted ALLOCATED/SELECTED/FORCED students, so an
   elective that is tagged to everyone but not yet chosen showed 0. Migration 013 adds `planning_headcount`
   (allocated + selected + forced + tagged electives while selection is open) and Course Review uses it.
3. **Prior / Delta** were blank because cycles 24 and 25 have no prior cycle. Prior = that course's demand in the previous
   academic year's cycle; Delta = this year minus last year. They now read "Last year" and "Change" and show "-" when no
   prior cycle is linked. Link a prior cycle (`plan_cycle.prior_cycle_id`) to fill them.
4. **First-year batches have no Annexure** until it is loaded late in the year (2027-28 has none for UGLE2027, BDES2027,
   PGB2027, PGC2027, MSC2027, PGPEI2027). Migration 014 + `year1Blueprint.js` copy the first-year map forward.

## Policy: the Annexure wins, the Excel is flagged

Wherever the manual Excel plan disagrees with the Annexure, the Excel row is flagged (never the Annexure). Run the tool
for any workbook and academic year:

```
node server/scripts/planning/reconcileExcelPlan.js --excel "<file.xlsx>" --sheet "<sheet>" --ay 2026-27 --cycle 24 --out <dir>
```

It is read-only. It writes `excel-vs-annexure-AY-<ay>.csv` (every Excel offering with a verdict and reason) and
`annexure-missing-from-excel-AY-<ay>.csv` (Annexure core offerings that have students but are missing from the Excel).
Results for all three workbooks are in `docs/planning/reconciliation/`. Matching rules: the Annexure's "Sem 1/2" covers
Sem-1, Sem-2 and Term-1..Term-4; "30 - 50" capacities use the upper bound.

| Verdict | Meaning |
|---|---|
| OK / OK_AT_SECTION_BOUNDARY | agrees with the Annexure (boundary = within 2 students of a section edge) |
| PENDING_NO_STUDENTS_YET | core in the Annexure but nobody holds the major/minor yet; not an Excel error, resolves when majors are imported |
| EXCEL_FLAG_NOT_IN_ANNEXURE | the Annexure has no row for that batch and course this year |
| EXCEL_FLAG_SEMESTER | the Annexure places the course in a different semester |
| EXCEL_FLAG_CORE_VS_ELECTIVE | core in one, elective in the other |
| EXCEL_FLAG_CREDITS | credits differ |
| EXCEL_FLAG_MORE/FEWER_SECTIONS | sections differ from what the headcount needs at the Excel capacity |
| ANNEXURE_CORE_MISSING_FROM_EXCEL | the Annexure requires it (students allocated) but the Excel omits it |

| Workbook / AY | Excel offerings | OK | Not in Annexure | Semester | Core vs elective | Credits | Sections | Pending | Annexure core missing |
|---|---|---|---|---|---|---|---|---|---|
| 2026-27 (own workbook, cycle 24) | 1479 | 843 | 420 | 24 | 96 | 7 | 42 | 47 | 86 |
| 2027-28 (cycle 25) | 1515 | 509 | 844 | 33 | 21 | 1 | 44 | 63 | 33 |
| 2025-26 (3rd workbook, no cycle) | 1491 | 886 | 501 | 28 | 75 | 1 | - | - | 0 |
| 2026-27 as seen in the 3rd workbook | 1531 | 843 | 531 | 71 | 81 | 5 | - | - | 0 |

Biggest concentrations: BDES2026 has 216 offerings the Annexure does not list (its Annexure has only 49 rows); all
first-year batches of 2027-28 (UGLE2027 and BDES2027 356 each, PGB2027 38, PGC2027 28, PGPEI2027 26, MSC2027 14, PHD2027 3)
have no Annexure yet; PGPEI and PHD have no Annexure in either year; UGLE2025 has 70 offerings outside the Annexure.

## Workflow change (Allocate / Build)

`SETUP -> ALLOCATION -> COURSE_REVIEW` (Allocate), then `ELECTIVES -> SECTIONING -> FACULTY -> FINAL` (Build).
Capacity Planning is retired. Completing Student Electives freezes demand (what Capacity's freeze did, using final
selections) and is the gate for Sectioning. Cycles that completed the old Capacity stage keep working.

## Year-1 blueprint

`app.plan_year1_blueprint` holds the first-year map per batch family (UGLE, BDES, PGB, PGC, MSC, ...). Each allocation run
refreshes it from every real first-year Annexure (ignored if it is under half the size of the existing blueprint, so a
half-loaded import cannot degrade it) and, for a first-year batch with no Annexure of its own, copies the latest earlier
blueprint into `app.annexure` (code prefix `bpy1-`). Real rows replace the copies automatically.
Coverage against the 2027-28 Excel: PGB, PGC, MSC fully; UGLE all courses present (9 of 16 as core); BDES 7 of 16;
PGPEI / PHD have no source Annexure at all and need a manual blueprint.

## Deploy order

1. Apply `013_headcount_view_planning_headcount.sql` and `014_year1_blueprint.sql` (manual, never at startup).
2. Deploy, restart ACPserver (rolling) and the frontend.
3. Re-run Allocation for the open cycles, then check Course Review.

## Left for a decision

- Excel vs Annexure disagreements (OTHER_SEMESTER / ELECTIVE): the Annexure is updated each year; which side wins?
- "Core rows are never removed" leaves old ALLOCATED core rows in place after a re-run (74 rows on the clone carry a
  "blocked by previously enrolled" reason but still count). Business rule, left as is.
- BDES2026 gets no allocation at all on the clone (49 Annexure rows, label "Sem-1/2"); not investigated yet.
- PGPEI / PHD blueprints.
