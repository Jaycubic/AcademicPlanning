# PHASE 3 — Rust Stateless Section Engine + Node/Rust Contract

**Owner:** Team A / Engineer A  
**Dependency:** Phase 1 contract + Phase 2 Plan IR  
**Blocks:** Phase 4 persistence  
**Primary goal:** turn the existing Rust sectioning algorithms into a pure CPU service. Rust receives explicit inputs, computes section sizes and IDs, and returns JSON. Rust does not read or mutate the database.

> **Antigravity instruction:** Preserve the proven section-sizing mathematics where it is correct. Do not rewrite the algorithm simply for style. The architecture change is the important part: Rust becomes stateless and database-independent.

---

# 1. Final Rust boundary

The only planning calculation endpoint required for generation is:

```http
POST /v1/sectioning/plan
```

Request:

```json
{
  "version": "1",
  "defaults": {
    "strategy": "FILL_THEN_REBALANCE",
    "min_tail_ratio": 0.75
  },
  "letter_sets": [
    { "code": "UG", "letters": ["A", "B", "C", "D", "E"] }
  ],
  "offerings": [
    {
      "key": "UGLE2026|Sem-3|ACCT201",
      "batch": "UGLE2026",
      "semester": "Sem-3",
      "course_code": "ACCT201",
      "demand_count": 300,
      "capacity": 40,
      "section_prefix": "UGSEM3"
    }
  ]
}
```

Response:

```json
{
  "version": "1",
  "offerings": [
    {
      "key": "UGLE2026|Sem-3|ACCT201",
      "sections": [
        { "seq": 1, "section_id": "UGSEM3A", "section_letters": "A", "capacity": 40, "enrolled": 40 },
        { "seq": 2, "section_id": "UGSEM3B", "section_letters": "B", "capacity": 40, "enrolled": 40 }
      ]
    }
  ],
  "warnings": []
}
```

---

# 2. Files to create/modify in Rust

## Create

```text
src/contract.rs
src/engine/plan.rs
src/engine/section_id_v2.rs
src/handlers/sectioning_plan.rs
src/tests/golden_sectioning.rs
```

## Modify

```text
src/main.rs
src/lib.rs
src/handlers/mod.rs
src/handlers/sectioning.rs
src/engine/sectioning.rs
src/engine/letters.rs
src/engine/section_id.rs
src/engine/capacity.rs
src/dto.rs
src/errors.rs
Cargo.toml
```

## Delete from the final architecture

```text
src/apply.rs
```

Remove the `/v1/sectioning/apply` route after Node-side persistence is wired. Rust must no longer mutate `app.plan_*` tables.

The existing DB pool module can also be deleted if validation no longer needs database access:

```text
src/db.rs
```

If `db.rs` is still needed by an unrelated health check, replace it with a connectivity-free health response; the service should not require PostgreSQL to start.

---

# 3. Stateless service requirement

After this phase:

```bash
grep -Rni "sqlx\|postgres\|plan_cycle\|plan_section\|plan_offering" rust-planning-service/src
```

must return no database access from the sectioning calculation path.

The Rust process must be able to start on a laptop with only:

```text
RUST_LOG=info
PLANNING_INTERNAL_KEY=...
PORT=8078
```

No `DATABASE_URL` should be required by the section calculator.

---

# 4. DTO design

## `src/contract.rs`

Use serde structs; do not accept untyped `serde_json::Value` for the main algorithm.

Implement:

```rust
#[derive(Debug, Deserialize)]
pub struct SectioningPlanRequest {
    pub version: String,
    pub defaults: SectioningDefaults,
    pub letter_sets: Vec<LetterSet>,
    pub offerings: Vec<SectioningOfferingInput>,
}
```

And:

```rust
#[derive(Debug, Deserialize)]
pub struct SectioningDefaults {
    pub strategy: SectioningStrategy,
    pub min_tail_ratio: f64,
}
```

Offering:

```rust
pub struct SectioningOfferingInput {
    pub key: String,
    pub batch: String,
    pub semester: String,
    pub course_code: String,
    pub demand_count: i32,
    pub capacity: i32,
    pub section_prefix: String,
}
```

Response:

```rust
pub struct SectioningPlanResponse {
    pub version: String,
    pub offerings: Vec<SectioningOfferingOutput>,
    pub warnings: Vec<PlannerWarning>,
}
```

Each output section:

```rust
pub struct SectionPlanOutput {
    pub seq: i32,
    pub section_id: String,
    pub section_letters: String,
    pub capacity: i32,
    pub enrolled: i32,
}
```

---

# 5. Input validation

Before calculating:

- `version` must be supported.
- `min_tail_ratio` must be `(0, 1]`.
- `capacity >= 1`.
- `demand_count >= 0`.
- `key`, `batch`, `semester`, `course_code`, `section_prefix` must be non-empty.
- no duplicate offering keys.

Return HTTP 400 with:

```json
{
  "error": "invalid_request",
  "code": "INVALID_SECTIONING_INPUT",
  "details": [...]
}
```

Do not panic on malformed user input.

---

# 6. Preserve the section-size mathematics

The existing `engine/sectioning.rs` is already close to the desired behavior.

Keep `FillThenRebalance` semantics:

```text
1. Fill full sections at capacity.
2. Inspect remainder.
3. If remainder >= min_tail_ratio * capacity, keep a tail.
4. If remainder is too small, rebalance remainder across the previous section.
```

For:

```text
300 demand
40 capacity
0.75 tail ratio
```

expect:

```text
40,40,40,40,40,40,30,30
```

not:

```text
40,40,40,40,40,40,40,20
```

---

# 7. Engine interface

In `src/engine/plan.rs` implement:

```rust
pub fn compute_plan(
    request: &SectioningPlanRequest,
) -> Result<SectioningPlanResponse, PlanningEngineError>
```

Internally:

```text
validate_request
  -> for each offering
       resolve section sizes
       resolve letter set
       build IDs
  -> validate output
  -> return response
```

No I/O after request parsing.

---

# 8. Section letters

The current `SectionCoding` table remains the source of letter configuration in Node.

Rust should not know the database table.

Node sends the effective letter set in the request.

Implement in `src/engine/letters.rs`:

```rust
pub fn normalize_letters(input: &[String]) -> Result<Vec<String>, PlanningEngineError>
pub fn letter_at(index: usize, letters: &[String]) -> String
```

Support at minimum:

```text
A B C ... Z
AA AB AC ...
```

Do not assume one-character letters forever.

If the database currently stores one row per letter, Node flattens those rows before calling Rust.

---

# 9. Section ID construction

Use the existing section ID rules but move the actual database-independent function into:

```text
src/engine/section_id_v2.rs
```

Implement:

```rust
pub fn build_section_id(prefix: &str, letter: &str) -> String
pub fn validate_section_id(id: &str) -> bool
```

For the current reference pattern:

```text
UG + SEM + semester number + section letter
```

Examples:

```text
UGSEM3A
UGSEM3B
UGSEM3C
```

For a Term-based rule:

```text
UGTERM4A
```

Do not place batch-specific SQL or database lookups in this module.

---

# 10. Section IDs with merged sections

Generation does not merge sections.

Rust should return one canonical section letter per generated section.

Merged IDs such as:

```text
UGTERM4ABCDEF
```

are a **post-generation editing concern** handled by Phase 5/7.

Do not introduce merged-letter generation into the core generation algorithm.

This keeps generation deterministic and makes merged sections user-driven rather than accidental.

---

# 11. Strategy enum

Define:

```rust
pub enum SectioningStrategy {
    FillThenRebalance,
    Even,
}
```

Serde aliases are allowed:

```text
FILL_THEN_REBALANCE
EVEN
```

No third strategy should be accepted unless it is added deliberately in the contract and documented.

---

# 12. Output validation

Implement in `src/engine/plan.rs`:

```rust
fn validate_output(input: &SectioningOfferingInput, output: &SectioningOfferingOutput)
```

Assertions:

```text
sum(enrolled) == demand_count
sum(capacity) >= demand_count
all capacity <= configured capacity
section sequences contiguous from 1
section IDs unique within offering
section letters unique within offering
```

For `demand_count = 0`:

Return zero sections unless the Node generator explicitly requests a zero-demand manual/carry-forward structure. The input contract should not use Rust to invent a section solely because an offering exists.

---

# 13. Rust handler

Create `src/handlers/sectioning_plan.rs`:

```rust
pub async fn plan(
    payload: web::Json<SectioningPlanRequest>,
) -> Result<HttpResponse, PlanningEngineError>
```

It calls `compute_plan(&payload)` and returns JSON.

Do not spawn background tasks.

Do not write to the database.

---

# 14. Main route changes

In `src/main.rs`, keep:

```text
GET /health
POST /v1/sectioning/plan
```

Remove:

```text
POST /v1/sectioning/apply
```

Keep `/v1/validate/cycle` only if its final input becomes stateless as well. Otherwise remove it from the generation path and implement validation in Node.

The preferred final service is:

```text
/health
/v1/sectioning/plan
/v1/validate/plan   # optional
```

---

# 15. Node Rust proxy

Modify:

```text
server/service/planning/rustPlanningProxy.js
```

Implement:

```js
async function computeSectionPlan(payload, { timeoutMs = 30000 } = {})
```

Requirements:

- POST JSON to `/v1/sectioning/plan`.
- `X-Internal-Key` header.
- timeout 30 seconds by default.
- no automatic duplicate retry after the Rust request is sent. The operation is pure, so a retry is technically safe, but the first implementation should avoid masking latency issues.
- validate response shape before returning it.
- map network failure to `PLANNING_ENGINE_UNAVAILABLE`.
- map HTTP 400 to `PLANNING_ENGINE_INVALID_RESPONSE` only when the Node payload was already validated.

Response validation should use:

```js
function assertSectioningPlanResponse(value)
```

It must reject:

- duplicate output keys
- missing section arrays
- negative capacities
- mismatched demand totals

---

# 16. Node payload builder

Phase 3 must also create:

```text
server/service/planning/generation/sectioningPayload.js
```

Functions:

```js
function buildSectioningPayload(plan, sectionCoding, sectionIdRules)
function buildSectionPrefix(offering, rule)
function buildLetterSets(sectionCoding)
```

The payload must contain no DB IDs except the offering key if needed for correlation.

Rust must not need `annexure_id`, `cycle_id`, or PostgreSQL IDs.

---

# 17. Merge Rust result into Plan IR

Create:

```text
server/service/planning/generation/applySectioningResult.js
```

Implement:

```js
function applySectioningResult(plan, result)
```

Behavior:

- match by `offering.key`
- reject missing output for any input offering
- reject extra output offering keys
- replace only the `sections` array
- preserve offering metadata
- preserve source mode
- ensure `faculty = []`

---

# 18. Performance target

For a plan of roughly the scale of the reference workbook:

```text
~1,200 offerings
~1,800 sections
```

The Rust request should complete in milliseconds-to-low-seconds, not minutes.

Do not make one Rust HTTP request per offering.

There must be exactly:

```text
one HTTP request per generation
```

containing all sectioning inputs.

---

# 19. Rust tests

## Unit tests

Existing sectioning tests should remain.

Add:

```text
300 / 40 / 0.75 -> 40,40,40,40,40,40,30,30
20 / 40 / 0.75  -> 20
40 / 40         -> 40
41 / 40         -> 40,1 or strategy-specific legal rebalance
80 / 40         -> 40,40
120 / 40        -> 40,40,40
5 / 150         -> 5
```

The exact behavior for a remainder of 1 must be documented by the chosen strategy. Do not leave it accidental.

## Section-ID tests

At minimum:

```text
UGSEM3 + A -> UGSEM3A
UGSEM3 + Z -> UGSEM3Z
UGTERM4 + A -> UGTERM4A
```

If a rule uses multi-character letters, test `AA` as well.

---

# 20. Node/Rust contract tests

Create:

```text
server/service/planning/__tests__/rustPlanningContract.test.js
```

Use a real test HTTP server or a captured fixture. Do not mock the response object blindly.

Verify:

1. Node sends valid payload.
2. Rust returns valid shape.
3. 300/40 produces 8 sections.
4. Node merges those sections into Plan IR.
5. No database call occurs inside the Rust request.

---

# 21. Health endpoint

`GET /health` should return:

```json
{
  "status": "ok",
  "service": "rust-planning-service",
  "version": "..."
}
```

It must not require database connectivity.

Node's `health()` proxy should expose that to the internal diagnostics endpoint used by the admin console.

---

# 22. Verification commands

Rust:

```bash
cd rust-planning-service
cargo fmt --check
cargo test
cargo build
```

Search for DB mutation:

```bash
grep -RniE "INSERT INTO app.plan_|UPDATE app.plan_|DELETE FROM app.plan_|sqlx::query.*plan_" src
```

Expected: no DB mutation code in the final Rust service.

Node:

```bash
cd server
npm test -- rustPlanningContract
```

Manual:

```bash
curl http://127.0.0.1:8078/health
```

Then send a small `/v1/sectioning/plan` payload and inspect the exact section output.

---

# 23. Acceptance criteria

- [ ] Rust starts without PostgreSQL.
- [ ] `/v1/sectioning/plan` is pure and deterministic.
- [ ] Rust performs one calculation for the whole plan, not one request per course.
- [ ] Node sends all inputs explicitly.
- [ ] 300 students at capacity 40 produces `40,40,40,40,40,40,30,30`.
- [ ] Section IDs are generated deterministically.
- [ ] Rust cannot partially persist a plan.
- [ ] `/apply` is gone from the final runtime path.
- [ ] A Rust outage produces a structured Node error before the database transaction commits.
