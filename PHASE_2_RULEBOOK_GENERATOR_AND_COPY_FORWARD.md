# PHASE 2 — Rulebook Generator: Annexure + Demand + Copy-Forward

**Owner:** Team A / Engineer A  
**Dependency:** Phase 1  
**Blocks:** Phase 3 input contract, Phase 4 persistence  
**Primary goal:** convert all planning source data into one normalized in-memory Plan IR without asking the user to manually perform the old pipeline steps.

> **Antigravity instruction:** This is the most important business-rule phase. Do not invent rules based only on the sample XLSX. First use the existing allocation and Annexure code to understand what data the application actually produces. The XLSX is the golden expected output, not the sole definition of the rules.

---

# 1. Files to create

```text
server/service/planning/generation/inputLoader.js
server/service/planning/generation/cohortStrategy.js
server/service/planning/generation/demandBuilder.js
server/service/planning/generation/copyForwardBuilder.js
server/service/planning/generation/ownershipResolver.js
server/service/planning/generation/generationRules.js
server/service/planning/generation/planNormalizer.js
server/service/planning/generation/planValidator.js
server/service/planning/generation/generatePlan.js

server/service/planning/generation/__fixtures__/
  cohort_cases.json
  demand_cases.json
  copy_forward_cases.json
  capacity_cases.json

server/service/planning/generation/__tests__/
  inputLoader.test.js
  cohortStrategy.test.js
  demandBuilder.test.js
  copyForwardBuilder.test.js
  ownershipResolver.test.js
  generationRules.test.js
  planNormalizer.test.js
  planValidator.test.js
  generatePlan.test.js
```

---

# 2. Files to modify

```text
server/service/planning/demandService.js
server/service/planning/copyForwardService.js
server/service/planning/ownerResolver.js
server/service/planning/capacityResolver.js
server/service/planning/planningConfig.js
server/service/planning/normalizers.js
server/service/planning/semesterParser.js
server/service/planning/generation/planningGenerationOrchestrator.js
```

Do not create a second permanent version of every old service. Phase 2 should extract/reuse logic and move the orchestration into the new generation folder.

---

# 3. Source-of-truth rule

The generator reads from these inputs only:

```text
1. PlanCycle / cycle.config
2. Annexure
3. AnnexureStudentCourses
4. StudentsMajorMinor, only where necessary to explain/validate demand provenance
5. SectionCoding
6. PlanCoursePolicy
7. PlanSectionIdRule
8. PlanCourseOwner / master ownership data
9. Prior PlanCycle + PlanOffering + PlanSection for copy-forward
```

It must not read the uploaded Excel workbook during runtime.

It must not query Faculty to decide whether an offering should exist.

---

# 4. `inputLoader.js`

Implement a single read-only loader so the generator has an explicit input set.

Functions:

```js
async function loadGenerationInputs({ cycleId, transaction })
async function loadAnnexureInputs({ cycle, transaction })
async function loadDemandInputs({ cycle, transaction })
async function loadPriorCycleInputs({ cycle, transaction })
async function loadSectioningRules({ cycle, transaction })
```

`loadGenerationInputs()` returns:

```js
{
  cycle,
  annexureRows,
  demandRows,
  majorMinorRows,
  priorCycle,
  priorOfferings,
  priorSections,
  coursePolicies,
  sectionIdRules,
  sectionCoding,
  courseOwners
}
```

### Important

Load only columns needed by generation. Do not use `SELECT *` in the final implementation.

For `AnnexureStudentCourses` aggregate demand from the database rather than loading every student-course row into JavaScript for large plans.

The loader should return separate raw sources so each later rule can be unit tested.

---

# 5. Cohort strategy

## `cohortStrategy.js`

Implement:

```js
function parseBatch(batch)
function calculateCohortYear({ batch, academicYear })
function getProgramCode(batch)
function isDemandProgram(batch, config)
function isDemandCohort({ batch, academicYear, config })
function getGenerationMode({ batch, academicYear, config })
```

Expected modes:

```text
DEMAND
COPY_FORWARD
UNRESOLVED
```

### Cohort calculation

Use the existing cohort-year convention already used by planning config.

For example, for AY 2027-28:

```text
UGLE2027 -> year 1
UGLE2026 -> year 2
UGLE2025 -> year 3
UGLE2024 -> year 4
```

Do not hard-code `2027` into the implementation. Extract the four-digit batch year from the program/batch name.

### Default demand rule

Use:

```js
config.generation.demandPrograms = ['UGLE', 'BDES']
config.generation.demandCohortYears = [2, 3, 4]
```

Thus:

```text
UGLE2026 AY2027-28 -> DEMAND
UGLE2025 AY2027-28 -> DEMAND
UGLE2024 AY2027-28 -> DEMAND
UGLE2027 AY2027-28 -> COPY_FORWARD
```

For programs such as `PGB`, `PGC`, `PGPEI`, `MSC`, `PHD`, default to copy-forward unless a cycle configuration explicitly adds the program to `demandPrograms` and provides demand data.

Do not invent Major/Minor semantics for postgraduate programs.

---

# 6. Demand builder

## `demandBuilder.js`

Implement:

```js
async function buildDemandOfferings({ inputs, context })
async function aggregateDemand({ demandRows, config })
function mergeAnnexureMetadata({ demand, annexureIndex })
function deriveOfferingAttributes({ rows })
```

### Aggregation key

The unique key is:

```text
batch + semester + course_code
```

Do not use course code alone because the same course can occur in different semester/batch contexts.

### Demand counts

For each offering calculate:

```text
demandCount
majorDemand
secondaryMajorDemand
minorDemand
```

Use distinct `student_id`, not row count, for total student demand.

Do not count duplicate ledger rows as separate students.

### Course metadata

Join to Annexure using the strongest available key:

```text
academic_year + batch + semester + course_code
```

If multiple Annexure rows exist, resolve according to the existing Annexure semantics and emit a warning rather than silently picking random data.

Populate:

```text
course_title
credits
area
department
school
sessions
annexure_id
semester_unit
semester_no
```

### Missing Annexure handling

If demand exists but the corresponding Annexure row does not exist:

- do not fabricate credits/title
- add `PLANNING_INPUT_INCONSISTENT` warning
- block generation if the missing metadata is mandatory for the affected offering

Do not allow a generated offering with blank course title or null credits.

---

# 7. Attribute derivation

Implement in `generationRules.js`:

```js
function resolveMajorAttribute(rows)
function resolveMinorAttribute(rows)
function mergeAttributeValues(values)
```

Preserve the existing project semantics, including the configured mixed attribute rule.

Default:

```text
CORE_WINS
```

If any source rows identify a core/foundation-core constraint, do not lose it because another row is an elective.

Normalize missing attributes to `null` in the database model and only render `'-'` at export/UI time.

Do not store presentation placeholders like `'-'` as the canonical value.

---

# 8. Copy-forward builder

## `copyForwardBuilder.js`

Implement:

```js
async function buildCopyForwardOfferings({ inputs, context })
function mapPriorBatchToTargetBatch({ priorBatch, targetAcademicYear })
function shouldCopyOffering({ offering, strategy })
function copyOfferingStructure({ priorOffering, priorSections, target })
```

### Copy-forward source

Use the immediately previous academic plan cycle selected by `cycle.prior_cycle_id` when present.

If `prior_cycle_id` is not present, search for the latest earlier non-baseline cycle only if the existing business convention explicitly allows fallback. Prefer failing with a useful readiness warning rather than silently choosing a random prior year.

### What gets copied

Copy:

```text
course code
title
credits
area
department
school
semester structure
course attributes
sessions
section count
section sequence
section letters / IDs
section capacities
merged-letter structure where structurally valid
```

Do not copy:

```text
Primary Faculty
Secondary Faculty
faculty employment type
faculty credits
faculty IDs
approval state
old-cycle lock state
old remarks unless explicit setting says to copy remarks
```

Default `remark` is null on the new cycle.

### Batch shifting

Example:

```text
Prior cycle: UGLE2026
Target cycle: AY 2027-28
Target first year: UGLE2027
```

Transform the batch year only when the copy-forward rule is explicitly cohort-based.

Do not blindly replace every occurrence of `2026` with `2027` in arbitrary text.

### First-year behavior

For a first-year program, previous year's first-year plan becomes the new target first-year plan.

This is the replacement for manual “copy and paste Excel from last year + tweak it”.

### Special case: no prior plan

If no copy-forward source exists:

- do not create an empty fake plan
- return a structured `PLANNING_INPUT_MISSING` warning/error indicating which program/cohort is missing
- allow the cycle readiness API to tell the administrator exactly what is missing

---

# 9. Ownership resolver

## `ownershipResolver.js`

The plan should have ownership data before it is displayed, even though faculty is blank.

Implement:

```js
function resolveOfferingOwner({ annexure, manualOwner, priorOwner, ownerPolicy })
function resolveOwnerForCourseCode({ courseCode, sources, policy })
function buildOwnerSnapshot(owner)
```

Priority must follow:

```text
MANUAL course owner override
    > Annexure department/school/area
    > prior plan owner snapshot
    > unresolved
```

Do not copy ownership from Excel.

If ownership is unresolved, keep the offering but attach:

```js
flags: {
  owner_unresolved: true
}
```

Unless the absence of owner is structurally impossible, unresolved ownership should be a warning rather than a complete generation failure.

---

# 10. Capacity resolution

The effective capacity of an offering must be resolved before section calculation.

Implement in `generationRules.js` or reuse `capacityResolver.js` through a new wrapper:

```js
function resolveEffectiveCapacity({ cycle, offering, policy, annexure })
```

Precedence:

```text
1. cycle-specific batch + course policy
2. course policy
3. area policy
4. Annexure capacity
5. cycle default capacity
```

Do not permanently hard-code 40.

Default is 40 only because the current cycle setting says so.

Valid range:

```text
1..1000
```

User-facing settings may narrow this, but backend must support the full database range.

---

# 11. Sessions

Preserve `sessions` from the Annexure wherever available.

Do not create classroom allocation here.

The generated offering should expose the number/type of sessions as data for later timetable work.

`ClassroomMaster` is intentionally out of scope for generation.

---

# 12. Normalize into Plan IR

## `planNormalizer.js`

Implement:

```js
function normalizeOfferings(offerings)
function normalizeSectionPlaceholder(section)
function normalizeCredits(value)
function normalizeSemester(value)
function buildOfferingKey(offering)
function buildSectionKey(section)
```

Canonical key:

```text
OFFERING = batch|semester|course_code
SECTION = cycle_id|batch|semester|course_code|section_id
```

Ensure deterministic ordering:

```text
batch ASC
semester_no ASC
course_code ASC
section seq ASC
```

Do not rely on PostgreSQL default row ordering.

---

# 13. Generation rules module

## `generationRules.js`

Centralize business rule functions rather than scattering them across controllers.

Required functions:

```js
getGenerationModeForBatch()
shouldUseDemandLedger()
shouldUseCopyForward()
resolveEffectiveCapacity()
resolveOwner()
resolveAttributes()
shouldCarryForwardRemark()
shouldCreateFacultyRows()
shouldBlockGeneration()
```

`shouldCreateFacultyRows()` must always return `false` for standard generation.

---

# 14. Build complete Plan IR

## `generatePlan.js`

Implement:

```js
async function buildPlanIR({ inputs, context })
```

Pseudo-implementation:

```js
const demandOfferings = await buildDemandOfferings({ inputs, context });
const copyOfferings = await buildCopyForwardOfferings({ inputs, context });
const offerings = mergeNonOverlappingOfferings(demandOfferings, copyOfferings);
const owned = offerings.map(resolveOfferingOwner);
const normalized = normalizeOfferings(owned);
validatePlanIR(normalized);
return normalized;
```

Conflict policy:

If the same:

```text
batch + semester + course_code
```

appears in both demand and copy-forward candidates:

- demand source wins for configured demand cohorts
- emit a warning that copy-forward was ignored for this key
- never create duplicate offerings

---

# 15. Plan validation before Rust

## `planValidator.js`

Implement:

```js
function validatePlanIR(plan)
function validateUniqueOfferings(plan)
function validateRequiredFields(plan)
function validateDemandValues(plan)
function validateCapacityValues(plan)
function validateSourceModes(plan)
```

Hard failures:

- duplicate offering key
- blank batch
- blank semester
- blank course code
- blank course title
- non-positive credits
- invalid source mode
- negative demand
- invalid capacity

Warnings:

- unresolved owner
- no section ID yet
- no previous cycle for a configured copy-forward cohort

At this phase, sections may still be empty because Rust fills them later.

---

# 16. Integration into orchestrator

Modify `planningGenerationOrchestrator.js` so:

```js
context.services.buildPlan = buildPlanIR;
```

The orchestrator call order is now:

```text
buildPlanIR
  -> calculateSections [Phase 3]
  -> validate complete plan
  -> persist [Phase 4]
```

---

# 17. Test cases that must exist

## Cohort tests

At minimum:

```text
UGLE2027 + AY2027-28 -> year1/COPY_FORWARD
UGLE2026 + AY2027-28 -> year2/DEMAND
UGLE2025 + AY2027-28 -> year3/DEMAND
UGLE2024 + AY2027-28 -> year4/DEMAND
PGB2027 + AY2027-28 -> COPY_FORWARD
```

## Demand tests

Given:

```text
student 1 -> ACCT201 -> major
student 2 -> ACCT201 -> major
student 3 -> ACCT201 -> minor
student 3 duplicate ledger row -> must not increase demand
```

expect:

```text
demandCount = 3
majorDemand = 2
minorDemand = 1
```

## Copy-forward tests

Given prior:

```text
UGLE2026
Sem-1
course AAA101
sections A/B
```

new cycle should create:

```text
UGLE2027
Sem-1
course AAA101
sections A/B
```

with no faculty.

## Faculty test

After `buildPlanIR`, every offering must have:

```js
sections[].faculty.length === 0
```

---

# 18. Database query requirements

Do not make one SQL query per course.

Do not make one SQL query per student.

Allowed pattern:

```text
1 query: Annexure metadata
1 query: demand aggregate
1 query: prior offerings
1 query: prior sections
1 query: policies/rules
1 query: section coding
1 query: owner overrides
```

Use indexed columns already established by the planning migrations. Add indexes only when query plans prove they are necessary; do not create speculative indexes in this phase.

---

# 19. Golden-workbook parity preparation

Create a fixture with the known aggregate outputs from the reference workbook, but do **not** place the entire workbook inside source control.

Use:

```text
server/service/planning/generation/__fixtures__/golden_2027_28_expected.json
```

At minimum store:

```json
{
  "section_rows": 1799,
  "unique_courses": 909,
  "total_credits": 4537,
  "unique_offerings": 1160,
  "faculty_required": 383,
  "faculty_strength": 204,
  "faculty_sufficiency": -186
}
```

Department totals should be added in Phase 4 when summary code exists.

---

# 20. Verification commands

```bash
cd server
npm test -- generation
npm test -- cohortStrategy
npm test -- demandBuilder
npm test -- copyForwardBuilder
```

Run targeted SQL/data checks against development data:

```bash
node server/scripts/planning/discovery.js
```

The discovery output must confirm which program prefixes and capacities actually exist.

---

# 21. Acceptance criteria

- [ ] No Excel import is required for generation.
- [ ] First-year cohorts use deterministic copy-forward.
- [ ] Year 2–4 configured demand cohorts are created from allocation data.
- [ ] Postgraduate/non-demand cohorts default to copy-forward.
- [ ] Duplicate demand rows do not inflate student count.
- [ ] Ownership is resolved before the plan reaches UI.
- [ ] Capacity is configurable.
- [ ] No faculty assignment happens.
- [ ] All generation inputs enter one Plan IR.
- [ ] Plan IR validates before persistence.
- [ ] Phase 3 can consume Plan IR without querying the database.
