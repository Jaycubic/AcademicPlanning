# PHASE 1 — Direct Planning Execution + Contract Reset

**Owner:** Team A / Engineer A  
**Dependency:** `00_OVERVIEW.md` only  
**Blocks:** Phases 2–9  
**Primary goal:** remove planning-generation dependence on BullMQ/job polling and establish one direct, deterministic generation API contract.

> **Antigravity instruction:** Implement only the files listed in this document. Do not implement course-generation rules, the Rust redesign, or the new grid UI in this phase. This phase establishes the execution path and contracts those later phases will use.

---

## 1. What this phase changes

The current system has several separate planning jobs and a pipeline runner. Those paths are too indirect for an annual planning operation and make frontend debugging unnecessarily difficult.

After this phase:

```text
POST /api/planning/cycles/:id/generate
        |
        v
planningGenerationOrchestrator.generatePlan()
        |
        +-- input loading      [Phase 2 implementation]
        +-- deterministic rules [Phase 2]
        +-- Rust computation   [Phase 3]
        +-- persistence        [Phase 4]
```

Phase 1 creates the orchestration shell and removes planning generation from the queue architecture. The methods that actually build the plan may be placeholders until Phase 2/3, but the API contract must be final.

---

# 2. Files to create

```text
server/service/planning/generation/
  planningGenerationOrchestrator.js
  generationContext.js
  generationErrors.js
  generationLock.js
  generationResult.js

server/service/planning/contracts/
  generationRequest.js
  generationResponse.js
  planIR.js

server/controllers/planning/generationController.js
server/routes/planningGenerationRoutes.js

server/service/planning/generation/__tests__/
  generationContext.test.js
  generationResult.test.js
  generationErrors.test.js
  generationLock.test.js
```

---

# 3. Files to modify

```text
server/app.js
server/routes/planningPipelineRoutes.js
server/routes/planningGuideRoutes.js
server/controllers/planning/pipelineController.js
server/controllers/planning/guideController.js
server/service/planning/guide/readinessRules.js
server/service/planning/rustPlanningProxy.js
server/service/planning/planningConfig.js
server/models/planning/PlanCycle.js
server/models/planning/index.js
```

If a file has already been modified by an earlier engineer after branch creation, rebase before editing. Do not create duplicate route registrations.

---

# 4. Delete / retire from generation path

Do **not** delete the generic queue infrastructure in this phase if export/notification handlers still use it.

The following planning-generation paths must become unreachable:

```text
server/queues/planningQueue.js     # keep file if export/notification still use it
server/workers/planning/pipelineHandler.js
server/service/planning/guide/pipelineRunner.js
```

If deleting the last two causes imports elsewhere, replace those imports first with the new orchestrator contract. Delete only after `grep` confirms there are no runtime imports.

Do not delete `exportHandler.js`, `notifyHandler.js`, or feedback indexing merely because they share the queue infrastructure.

---

# 5. New request contract

## 5.1 `server/service/planning/contracts/generationRequest.js`

Implement:

```js
function normalizeGenerationRequest(body = {})
```

Return exactly:

```js
{
  cycleId: Number,
  options: {
    force: Boolean,
    defaultCapacity: Number | null,
    sectioningStrategy: 'FILL_THEN_REBALANCE' | 'EVEN' | null,
    minTailRatio: Number | null
  }
}
```

Rules:

- `cycleId` comes from route params, not request body; the controller supplies it.
- `force` defaults to `false`.
- `defaultCapacity`, `sectioningStrategy`, and `minTailRatio` default to `null` meaning “use cycle settings”.
- Reject unknown sectioning strategy.
- Reject capacity below 1.
- Reject capacity above 1000.
- Reject tail ratio outside `[0.10, 1.00]`.
- Do not allow clients to set status, source type, faculty, timestamps, owner IDs, or database IDs.

Implement:

```js
validateGenerationOptions(options)
```

It returns an array of normalized validation errors. The controller converts non-empty errors to `400 PLANNING_INVALID_OPTIONS`.

---

# 6. New response contract

## `server/service/planning/contracts/generationResponse.js`

Implement:

```js
buildGenerationResponse({ cycle, summary, sourceSummary, warnings, requestId })
```

Return:

```js
{
  data: {
    cycle_id: cycle.id,
    academic_year: cycle.academic_year,
    status: cycle.status,
    summary: {
      section_rows: 0,
      offerings: 0,
      unique_courses: 0,
      total_credits: 0,
      faculty_assigned: 0
    },
    source_summary: {
      demand_offerings: 0,
      copied_forward_offerings: 0,
      manual_offerings: 0
    },
    warnings: []
  },
  meta: {
    request_id: requestId
  }
}
```

Do not return queue/job IDs.

---

# 7. Generation errors

## `server/service/planning/generation/generationErrors.js`

Create an error factory with these codes:

```text
CYCLE_NOT_FOUND                  404
CYCLE_LOCKED                     409
PLANNING_ALREADY_GENERATING      409
PLANNING_INVALID_OPTIONS         400
PLANNING_INPUT_MISSING           422
PLANNING_INPUT_INCONSISTENT      422
PLANNING_ENGINE_UNAVAILABLE      503
PLANNING_ENGINE_INVALID_RESPONSE 502
PLANNING_VALIDATION_FAILED       422
PLANNING_PERSIST_FAILED          500
```

Implement:

```js
class PlanningGenerationError extends Error
createGenerationError(code, message, details)
httpStatusForGenerationError(code)
```

Never leak SQL errors, Sequelize stack traces, or Rust internal stack traces to the browser.

---

# 8. Generation context

## `server/service/planning/generation/generationContext.js`

Implement:

```js
createGenerationContext({ cycle, actor, requestId, options })
```

It must contain:

```js
{
  cycleId,
  academicYear,
  annexureAcademicYear,
  actor: { userId, username, role },
  requestId,
  options,
  startedAt,
  progress: {
    stage,
    message
  },
  warnings: []
}
```

Implement:

```js
setGenerationProgress(context, stage, message)
addGenerationWarning(context, code, message, details)
```

The progress object is request-local only. Do **not** write heartbeat/progress rows to Redis.

Allowed stages:

```text
LOAD_INPUTS
BUILD_PLAN
CALCULATE_SECTIONS
VALIDATE_PLAN
SAVE_PLAN
FINALIZE
```

The UI can use these messages in a modal/spinner, but generation does not require a persistent progress channel.

---

# 9. Generation lock

## `generationLock.js`

Use PostgreSQL transaction-scoped advisory locking or an existing cycle-row locking mechanism. Preferred implementation:

```js
async function acquireGenerationLock(transaction, cycleId)
async function releaseGenerationLock(transaction, cycleId)
```

Use PostgreSQL advisory transaction lock:

```sql
SELECT pg_advisory_xact_lock(hashtext('academic_planning_generate:' || :cycleId));
```

Because it is transaction scoped, it automatically releases on commit/rollback. `releaseGenerationLock()` may simply exist as a no-op helper so the orchestrator is explicit.

Do **not** build an application-level in-memory mutex. Multiple Node processes may exist.

---

# 10. Plan IR contract

## `server/service/planning/contracts/planIR.js`

Define the normalized JavaScript object shape. Do not use a class hierarchy.

Top-level:

```js
{
  cycle: {
    id,
    academicYear,
    annexureAcademicYear,
    defaultCapacity,
    minTailRatio,
    sectioningStrategy
  },
  offerings: [
    {
      key: `${batch}|${semester}|${courseCode}`,
      batch,
      semester,
      semesterUnit,
      semesterNo,
      courseCode,
      courseTitle,
      credits,
      area,
      department,
      school,
      departmentId,
      schoolId,
      majorAttribute,
      minorAttribute,
      demandCount,
      majorDemand,
      secondaryMajorDemand,
      minorDemand,
      capacityResolved,
      sessions,
      source,
      annexureId,
      sections: []
    }
  ]
}
```

Each section:

```js
{
  seq,
  sectionId,
  sectionLetters,
  capacity,
  enrolled,
  majorAttribute,
  minorAttribute,
  source,
  isMerged,
  mergedLetters,
  status: 'ACTIVE',
  remark: null,
  faculty: []
}
```

The contract must explicitly state:

```text
faculty = [] during generation
```

---

# 11. Orchestrator shell

## `planningGenerationOrchestrator.js`

Implement:

```js
async function generatePlan({ cycleId, actor, requestId, options = {} })
```

The function must:

1. Load cycle.
2. Check existence.
3. Check lock state.
4. Normalize options.
5. Start a Sequelize transaction.
6. Acquire generation advisory lock.
7. Call `createGenerationContext()`.
8. Call an injected generation implementation interface:

```js
const plan = await context.services.buildPlan(context, transaction);
```

For Phase 1, this can be a function imported from a placeholder module that throws:

```text
GENERATION_ENGINE_NOT_IMPLEMENTED
```

But Phase 2 will replace it. Do not leave the placeholder in the merged final branch.

9. The orchestrator then invokes `context.services.calculateSections(plan, context)`.
10. Invoke `context.services.validatePlan(plan, context)`.
11. Invoke `context.services.persistPlan(plan, context, transaction)`.
12. Set status `SECTIONED`.
13. Commit transaction.
14. Return `buildGenerationResponse()`.

The transaction must encompass all database mutations.

If any stage throws:

- rollback automatically
- leave prior plan untouched
- leave cycle in previous state
- return a structured error

Do not clear the old plan before the new plan has been fully validated.

---

# 12. Regeneration safety

Generation needs explicit semantics for `force`.

## First generation

Allowed when cycle is `DRAFT`.

## Regeneration of an unlocked generated cycle

Allowed only with:

```json
{ "force": true }
```

and only if the cycle is not `LOCKED`.

Before replacing an existing generated plan, the orchestrator must record a snapshot marker in the audit log in a later phase. Phase 1 only reserves the hook:

```js
await context.services.beforeRegeneration(context, transaction)
```

Phase 4 implements the real snapshot/safety behavior.

Never regenerate an `UNDER_REVIEW` or `LOCKED` cycle.

---

# 13. Controller

## `server/controllers/planning/generationController.js`

Implement:

```js
async function generate(req, res)
async function getGenerationReadiness(req, res)
```

`generate`:

1. Parse cycle ID.
2. Load cycle.
3. Run permission gate using existing planning permission utilities.
4. Accept normalized options.
5. Invoke orchestrator.
6. Return HTTP 200 when complete.
7. Return structured error codes on failure.

The endpoint should return 200, not 202, because this operation is intentionally synchronous.

`getGenerationReadiness` should be a lightweight preflight that tells the UI whether generation can start. It must not mutate data.

Response:

```json
{
  "data": {
    "ready": true,
    "cycle_id": 123,
    "reasons": [],
    "warnings": []
  }
}
```

Do not expose internal stage names here.

---

# 14. Route

## `server/routes/planningGenerationRoutes.js`

Create:

```js
router.post('/cycles/:id/generate', permissionGate(...), generationController.generate);
router.get('/cycles/:id/generation-readiness', permissionGate(...), generationController.getGenerationReadiness);
```

Use the same router registration style as existing planning routes.

Register the router in `server/app.js` once under:

```text
/api/planning
```

Do not register a second `/api/planning` root.

---

# 15. Retire old normal-generation routes

In `planningPipelineRoutes.js`, mark or remove normal-use routes for:

```text
POST /cycles/:id/demand/run
POST /cycles/:id/copy-forward/run
POST /cycles/:id/sections/generate
```

The individual services may survive internally for reuse while Phase 2 is implemented, but the frontend must no longer call these endpoints.

In `guideController.js`, remove the normal-use pipeline command:

```text
POST /cycles/:id/pipeline/run
```

Keep `GET /start-context` and `GET /cycles/:id/readiness` only if still used by the console.

---

# 16. Rust proxy contract reservation

Modify `server/service/planning/rustPlanningProxy.js` so its final public methods become:

```js
async function computeSectionPlan(payload, options = {})
async function validateSectionPlan(payload, options = {})
async function health(options = {})
```

Phase 3 will implement the full payload.

Phase 1 must remove any new code that lets the Node server ask Rust to mutate the database.

Do not implement `apply` in the new contract.

---

# 17. Config simplification

Modify `server/service/planning/planningConfig.js` to expose one configuration tree:

```js
const DEFAULT_PLANNING_CONFIG = {
  generation: {
    demandCohortYears: [2, 3, 4],
    demandPrograms: ['UGLE', 'BDES'],
    copyForwardOtherPrograms: true
  },
  sectioning: {
    defaultCapacity: 40,
    minTailRatio: 0.75,
    strategy: 'FILL_THEN_REBALANCE'
  },
  faculty: {
    autoAssign: false,
    workloadCredits: 12
  },
  ownership: {
    priority: ['MANUAL', 'ANNEXURE', 'PRIOR_PLAN']
  },
  firstYear: {
    source: 'PRIOR_CYCLE'
  }
};
```

Export:

```js
getDefaultPlanningConfig()
mergePlanningConfig(cycleConfig)
validatePlanningConfig(config)
```

Do not remove legacy config keys until later phases have migrated callers.

---

# 18. Test requirements

## Unit tests

`generationRequest.test.js` is not required because the request module is deterministic and can be covered by controller tests; still test the exported functions if used directly.

Required tests:

- default options normalize correctly
- invalid capacity rejected
- invalid tail ratio rejected
- invalid strategy rejected
- generation error maps to correct HTTP code
- response envelope contains required fields
- generation lock SQL is called inside transaction

## Contract smoke test

Create:

```text
server/scripts/planning/direct-generation-smoke.js
```

It must:

1. Find an existing DRAFT cycle.
2. Perform readiness check.
3. Invoke the direct service against a `--dry-run-contract` mode or mock services.
4. Print:

```text
DIRECT_GENERATION_ROUTE: PASS
NO_QUEUE_JOB: PASS
ERROR_ENVELOPE: PASS
```

Do not generate a production plan from this script.

---

# 19. Verification commands

```bash
cd server
npm test -- --runInBand
```

Search for planning generation queue calls:

```bash
grep -RniE "addPlanningJob.*(PIPELINE_RUN|DEMAND_RUN|COPYFWD_RUN|SECTIONING_APPLY)|pipelineRunner|PIPELINE_RUN" server Code/src
```

The only allowed remaining references should be transitional code explicitly marked for later deletion, not frontend runtime calls.

Search for the new route:

```bash
grep -Rni "cycles/:id/generate\|generation-readiness" server
```

Manual API test:

```bash
curl -X POST \
  http://localhost:5000/api/planning/cycles/<ID>/generate \
  -H 'Content-Type: application/json' \
  -d '{}'
```

At this phase it is acceptable for the internal generator to return the explicit not-implemented code, but the route, permissions, transaction boundary, and error envelope must work.

---

# 20. Acceptance criteria

- [ ] Direct `POST /cycles/:id/generate` exists.
- [ ] It returns HTTP 200 on successful completion rather than 202/job ID.
- [ ] Planning generation no longer requires Redis.
- [ ] No new Rust DB mutation path is introduced.
- [ ] Generation is transaction-scoped.
- [ ] Concurrent generation on the same cycle is blocked.
- [ ] Structured error codes exist.
- [ ] Frontend old job state/event mismatches are no longer part of the new path.
- [ ] Phase 2 can build the plan by plugging into the orchestrator without changing the route contract.
