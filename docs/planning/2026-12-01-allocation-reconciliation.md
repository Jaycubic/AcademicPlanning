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

## Verdicts in the CSVs

| Verdict | Meaning | Action |
|---|---|---|
| EXACT | Sections needed at the Excel capacity = Excel sections | none |
| AT_SECTION_BOUNDARY | Within 2 students of a section boundary | none |
| NO_STUDENTS | Annexure has it as core, but nobody in the batch holds that major/minor yet | resolves when majors are declared / imported |
| ANNEXURE_OTHER_SEMESTER | Annexure places the course in a different semester than the Excel | Annexure was updated; decide which is right |
| ANNEXURE_ELECTIVE | Annexure lists it as elective; Excel marks it core | decide which is right |
| NOT_IN_ANNEXURE | No Annexure row for the batch that year | load the Annexure (year-1 batches: blueprint) |
| EXCEL_MORE_SECTIONS / EXCEL_FEWER_SECTIONS | Planner chose a different number of sections than the headcount needs | planner decision to confirm |

2026-27 (422 core offerings): EXACT 166, AT_SECTION_BOUNDARY 26, NO_STUDENTS 47, NOT_IN_ANNEXURE 91,
ANNEXURE_ELECTIVE 39, ANNEXURE_OTHER_SEMESTER 14, EXCEL_MORE 21, EXCEL_FEWER 18.
2027-28 (361): EXACT 130, AT_SECTION_BOUNDARY 11, NO_STUDENTS 62 (mostly UGLE2026, who declare majors during 2026-27),
NOT_IN_ANNEXURE 87 (all year-1 batches), EXCEL_MORE 26, EXCEL_FEWER 24, OTHER_SEMESTER 12, ANNEXURE_ELECTIVE 9.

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
