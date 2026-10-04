# PHASE 3 — Rust Planning Service: Sectioning Engine + Cycle Validation

**Owner:** Member A  **Needs:** Phase 1 (schema, fixtures) merged; Phase 2 offerings to test against
**Read first:** `00_OVERVIEW.md` §4, §7; `PHASE_1_FOUNDATION.md` §3.1 (DDL) and §5.3 (section-id vectors); the **sample service** `rust-masterclass-service/` — specifically `Cargo.toml`, `src/main.rs` (the `check_internal_key` middleware + `AppState` wiring), `src/config.rs`, `src/db.rs`, `Makefile`, `deploy/rust-masterclass-service.service`, and `server/service/rustMasterClassProxy.js`. **Copy that structure; do not invent a new one.**

> **Antigravity prompt header:** *Create a new crate `rust-planning-service` next to `rust-masterclass-service` mirroring its structure. Implement pure engine functions first with exhaustive tests, then DB-backed handlers. Never write outside `plan_*` tables. Node is the only caller.*

---

## 1. Owns (all new)
```
rust-planning-service/
  Cargo.toml  Cargo.lock  Makefile  .env.example  .gitignore
  deploy/rust-planning-service.service
  src/main.rs  src/config.rs  src/db.rs  src/auth.rs  src/errors.rs
  src/dto.rs                    (request/response structs)
  src/engine/mod.rs
  src/engine/sectioning.rs      (PURE: plan sizes)
  src/engine/letters.rs         (PURE: letters, merge)
  src/engine/semester.rs        (PURE: parse 'Term-4','Sem-3','Sem-1/2','Summer Term')
  src/engine/section_id.rs      (PURE: rule resolve + build id)
  src/engine/capacity.rs        (PURE: precedence resolver)
  src/apply.rs                  (DB: sectioning apply)
  src/validate.rs               (DB: cycle validation)
  src/handlers/mod.rs  src/handlers/health.rs  src/handlers/sectioning.rs  src/handlers/validate.rs
  tests/sectioning_props.rs  tests/section_id_vectors.rs  tests/fixtures/sectioning_vectors.json
Node side (Phase 3 also owns):
server/service/planning/rustPlanningProxy.js
server/workers/planning/sectioningHandler.js         (registers SECTIONING_APPLY)
server/controllers/planning/pipelineController.js    (APPEND P3 functions under the P3 marker)
server/routes/planningPipelineRoutes.js              (APPEND under "// ===== P3 ROUTES BELOW")
```

## 2. Crate setup

### 2.1 `Cargo.toml` (same style as the sample)
```toml
[package]
name = "rust-planning-service"
version = "0.1.0"
edition = "2021"

[[bin]]
name = "rust-planning-service"
path = "src/main.rs"

[dependencies]
actix-web  = "4"
tokio      = { version = "1", features = ["full"] }
sqlx       = { version = "0.7", features = ["runtime-tokio-rustls", "postgres", "chrono", "json"] }
serde      = { version = "1", features = ["derive"] }
serde_json = "1"
regex      = "1"
once_cell  = "1"
anyhow     = "1"
thiserror  = "1"
tracing    = "0.1"
tracing-subscriber = { version = "0.3", features = ["env-filter"] }
dotenv     = "0.15"

[profile.release]
opt-level = 3
lto = true
codegen-units = 1
```
(**No `bigdecimal`**: cast NUMERIC to `float8` / `::int` in SQL and read as `f64`/`i32`.)

### 2.2 `.env.example`
```
DATABASE_URL=postgres://user:pass@127.0.0.1:5432/academicplanning
PORT=8088
INTERNAL_API_KEY=change-me
DB_POOL_MAX=10
RUST_LOG=rust_planning_service=info,actix_web=warn
```
`config.rs`: `Config::from_env()` reading the above (`PORT` default 8088, `DB_POOL_MAX` default 10; missing `DATABASE_URL`/`INTERNAL_API_KEY` → `anyhow::bail!`).
`db.rs`: identical to sample (`PgPoolOptions`). The pool connects with `search_path=app` **not assumed** — always schema-qualify `app.table`.
`auth.rs`: copy `check_internal_key` from the sample `main.rs`; `/health` is public.
`main.rs`: bind **`127.0.0.1:{port}`**; scope `/v1`; `web::JsonConfig::default().limit(8 * 1024 * 1024)`; same tracing init as sample.
`errors.rs`: `enum AppError { BadRequest(String), NotFound(String), Conflict(String), Db(sqlx::Error), Internal(String) }` implementing `ResponseError` → JSON `{ "error": "<msg>", "code": "BAD_REQUEST|NOT_FOUND|CONFLICT|DB|INTERNAL" }` (Node's proxy reads `error` and `code`).
`deploy/rust-planning-service.service` + `Makefile`: copy the sample's, replacing names and `WorkingDirectory=/opt/View/AcademicPlanning/rust-planning-service`.

---

## 3. Pure engine (write + test BEFORE any DB code)

### 3.1 `engine/sectioning.rs`
```rust
pub enum Strategy { FillThenRebalance, Even }
pub struct PlanInput { pub enrolled: u32, pub cap: u32, pub min_tail_hundredths: u32 /*0..=100*/, pub strategy: Strategy }
pub fn plan_sizes(i: &PlanInput) -> Result<Vec<u32>, String>   // Err if cap == 0
```
**Integer math only.** `min_tail = (min_tail_hundredths * cap + 99) / 100` (ceil). Convert Node's `0.75` → `75` with `(ratio*100).round()`.

`FillThenRebalance` (default, matches the user's example):
```
if enrolled == 0         → []
q = enrolled / cap ; r = enrolled % cap
if q == 0                → [enrolled]                       // 3 or 5 students → one small section
if r == 0                → [cap; q]
if r >= min_tail         → [cap; q] ++ [r]
else                     → [cap; q-1] ++ split2(cap + r)    // rebalance last full + remainder
split2(t) = [ceil(t/2), floor(t/2)]
```
`Even`: `k = ceil(enrolled/cap)`; `base = enrolled / k`; `extra = enrolled % k`; first `extra` sections get `base+1` (descending order).

**Golden vectors** (`tests/fixtures/sectioning_vectors.json`, consumed by `tests/sectioning_props.rs`; fields `n, cap, ratio_pct, strategy, expect`):

| n | cap | ratio% | strategy | expected sizes |
|---|---|---|---|---|
| **300** | **40** | 75 | FILL | **[40,40,40,40,40,40,30,30]** ← the user's example |
| 0 | 40 | 75 | FILL | [] |
| 3 | 40 | 75 | FILL | [3] |
| 5 | 40 | 75 | FILL | [5] |
| 40 | 40 | 75 | FILL | [40] |
| 41 | 40 | 75 | FILL | [21,20] |
| 70 | 40 | 75 | FILL | [40,30] |
| 80 | 40 | 75 | FILL | [40,40] |
| 130 | 40 | 75 | FILL | [40,40,25,25] |
| 290 | 40 | 75 | FILL | [40,40,40,40,40,40,25,25] |
| 75 | 75 | 75 | FILL | [75] |
| 76 | 75 | 75 | FILL | [38,38] |
| 300 | 750 | 75 | FILL | [300] |
| 300 | 40 | 75 | EVEN | [38,38,38,38,37,37,37,37] |
| 41 | 40 | 75 | EVEN | [21,20] |
| 10 | 25 | 100 | FILL | [10] |
| 60 | 25 | 75 | FILL | [25,18,17] |

**Property tests** (loops, no new crate): for `n∈0..=2000`, `cap∈{5,10,25,30,40,50,60,75}`, `ratio∈{50,75,100}`, both strategies → (a) `sum==n`; (b) every size `≥1` and `≤cap`; (c) sizes non-increasing; (d) section count `≤ ceil(n/cap)+1`.

### 3.2 `engine/letters.rs`
`letters_for(index) -> String`: `A+(index%26)` repeated `index/26 + 1` times (`0→A, 25→Z, 26→AA, 27→BB, 52→AAA`). `merge(&[String]) -> String` concatenates. `tokenize(&str) -> Vec<String>` splits with regex `([A-Z])\1*` — **the `regex` crate has no back-references**, so implement by hand: scan chars, group consecutive identical letters (`"MNAABBCCDD"→[M,N,AA,BB,CC,DD]`, `"ABCD"→[A,B,C,D]`, `"AA"→[AA]`).
`LetterSource`: `Custom(Vec<String>)` (from `section_coding`) or `Generated`; `nth(i)`.
`next_free(source, used:&HashSet<String>, count) -> Vec<String>`: first `count` letters not in `used` (used = every token of every preserved section's `section_letters`).

### 3.3 `engine/semester.rs`
`parse(raw) -> Parsed { label, unit: Option<Unit>, no: Option<u32>, range: Option<(u32,u32)> }`, case-insensitive:
- `^\s*(sem|term)[\s\-]*(\d+)\s*$` → `SEM`→label `Sem-N`, `TERM`→label `Term N`
- `^\s*sem[\s\-]*(\d+)\s*/\s*(\d+)\s*$` → unit SEM, `no=None`, `range=(a,b)`
- contains `summer` → unit SUMMER, `no=None`
- else all `None`.
Must agree with Node's `normalizeSemester` (Phase 1 §5.1).

### 3.4 `engine/section_id.rs`
`struct Rule { priority, batch_regex, unit_regex, program_prefix, unit_token, number_mode, fixed_number, enabled }`.
`resolve_rule(rules, batch, parsed) -> Option<&Rule>`; compile each regex once (`Regex::new`), cache in a `Vec<(Rule, Regex, Regex)>`. `build(rule, parsed, letters, total_sections, single_suffix) -> Option<String>` — **identical logic to Node `sectionIdBuilder.buildSectionId`** (Phase 1 §5.3): `None` if no rule or `FROM_SEMESTER` with `no=None`; base = prefix+token+number; bare when `total_sections==1 && single_suffix=="NONE"`.
`tests/section_id_vectors.rs` loads the **shared** file with
`include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/../server/service/planning/__fixtures__/section_id_vectors.json"))` and asserts all `letters`, `merge`, `ids` vectors using the **seed rules** from Phase 1 §8 (hard-code those 7 rules in the test).

### 3.5 `engine/capacity.rs`
`resolve(cycle_default, policies, offering{batch,course_code,area}, annexure_cap) -> (u32, Source)` with the exact precedence of Phase 1 §5.4 minus the section override (apply at section level in Node/P4). String compare: `trim().to_lowercase()`.

---

## 4. Sectioning apply (`apply.rs`) — `POST /v1/sectioning/apply`

### 4.1 DTOs (`dto.rs`)
```rust
#[derive(Deserialize)] pub struct ApplyReq {
  pub cycle_id: i32,
  pub mode: ApplyMode,                 // "FILL_MISSING" | "REGENERATE_UNLOCKED"
  pub offering_ids: Option<Vec<i32>>,  // explicit scope (also allows non-DEMAND sources)
  pub batches: Option<Vec<String>>,
  pub dry_run: Option<bool>,
  pub user_id: Option<i32>,
}
#[derive(Serialize)] pub struct ApplyResp {
  pub cycle_id: i32, pub dry_run: bool, pub offerings_processed: u32,
  pub sections_created: u32, pub sections_updated: u32, pub sections_cancelled: u32, pub sections_deleted: u32,
  pub skipped: Vec<Skipped>, pub warnings: Vec<Warning>, pub preview: Option<Vec<OfferingPreview>> /* only when dry_run */ }
```
`OfferingPreview { offering_id, batch, semester, course_code, demand, capacity, capacity_source, sizes:[u32], section_ids:[Option<String>] }`.

### 4.2 Load phase (parameterised `sqlx::query_as`, schema-qualified)
1. Cycle: `SELECT id, status, default_capacity, min_tail_ratio::float8, sectioning_strategy, config FROM app.plan_cycle WHERE id=$1` → 404 if missing; **409 `CYCLE_STATE`** unless status ∈ `DEMAND_READY, SECTIONED` (admin may still run when `FACULTY_ENTRY` only with explicit `offering_ids`; otherwise 409).
2. `config->>'single_section_suffix'` (default `NONE`), `config->>'section_capacity_mode'` (default `SIZE`).
3. Policies, section-id rules (`enabled`, ordered by `priority`), letters (`SELECT section_alphabet FROM app.section_coding ORDER BY id`; custom only if ≥26 distinct single uppercase letters).
4. Offerings in scope: `status='ACTIVE' AND cycle_id=$1` AND (`source='DEMAND' AND demand_count>0` OR `id = ANY(offering_ids)`) AND (batches filter). Never `XLSX`/`COPY_FORWARD` unless explicit ids.
5. Existing ACTIVE sections for those offerings, with a boolean `has_faculty` (`EXISTS` on `plan_section_faculty`).

### 4.3 Per-offering algorithm
```
cap, cap_src = capacity::resolve(...); annexure_cap = offering.flags->>'annexure_capacity'
parsed = semester::parse(offering.semester)

if mode == FILL_MISSING and offering has ≥1 ACTIVE section → skip(reason "HAS_SECTIONS")

preserved = active sections where locked = true OR source = 'MANUAL'
engine_existing = other active sections ordered by seq
remaining = max(0, demand_count - Σ preserved.enrolled)

sizes = plan_sizes(remaining, cap, ratio, strategy)
total_sections = preserved.len() + sizes.len()

used_letters = ∪ tokenize(p.section_letters) for p in preserved
letters      = letters::next_free(source, used_letters, sizes.len())

for i, size in sizes:
   letters_i = (total_sections == 1 && suffix == NONE) ? None : Some(letters[i])
   sid       = section_id::build(rule, parsed, letters_i, total_sections, suffix)
   cap_i     = (capacity_mode == SIZE) ? size : cap          // SIZE: capacity = planned seats (300 → 40..40,30,30)
   enrolled  = size
   if i < engine_existing.len():  UPDATE in place (keeps section_pk → keeps faculty rows)
   else:                           INSERT (seq = max_seq + 1, source 'ENGINE', locked false)

extras = engine_existing[sizes.len()..]
   has_faculty ? UPDATE status='CANCELLED' (keep for audit) : DELETE
UPDATE plan_offering SET capacity_resolved = cap, flags = flags || {capacity_source, needs_resection:false}
```
Warnings to emit: `NO_SECTION_ID_RULE` (rule None), `PRESERVED_BARE_ID` (a preserved section kept a bare ID while total ≥ 2), `CAPACITY_CONFLICT` (flag from P2), `OWNER_UNRESOLVED`.
All DB writes for one request in **one transaction** (`pool.begin()`); `dry_run=true` → compute everything, build `preview`, then `rollback`. Chunk `INSERT`s with `UNNEST` arrays (one statement per table per chunk of 500) for speed.
At the end insert one `app.plan_audit_log` row: `entity='CYCLE', action='SECTIONING_APPLY', after=<ApplyResp minus preview>, user_id`.

**Never** modify: `locked=true` sections, `source='MANUAL'` sections, offerings of source `XLSX`/`COPY_FORWARD` (unless explicitly listed), cycle status.

---

## 5. Cycle validation (`validate.rs`) — `POST /v1/validate/cycle`
Request `{cycle_id, department_id?: i32, rules?: ["V001",…]}`; response `{counts:{ERROR:n,WARN:n}, findings:[{rule,severity,offering_id,section_pk,message,hint}], truncated:bool}` (cap 5,000 findings). One SQL per rule (all scoped by `cycle_id`, optional `o.department_id=$2`, `o.status='ACTIVE'`, `sec.status='ACTIVE'`):

| Rule | SQL idea |
|---|---|
| V001 | offerings with `demand_count>0` and `NOT EXISTS(active section)` |
| V002 | offerings where `demand_count > COALESCE(SUM(sec.capacity),0)` (group by offering) |
| V003 | sections `section_id IS NULL` |
| V004 | `GROUP BY offering_id, section_id HAVING COUNT(*)>1` (ignore NULL) |
| V005 | sections having a PRIMARY row where `COALESCE(p.credits,0)+COALESCE(s.credits,0) <> o.credits` (join PRIMARY `p`, LEFT JOIN SECONDARY `s`) → message includes both numbers |
| V006 | sections with no PRIMARY, or PRIMARY `is_tbd` — **only reported if** `config.allow_tbd_on_submit` is false as ERROR; otherwise WARN |
| V007 | SECONDARY exists and (no PRIMARY or PRIMARY `is_tbd`) |
| V008 | PRIMARY/SECONDARY with named person (not TBD) and `employment_type IS NULL OR ''` |
| V010 | `capacity < 1 OR capacity > 1000` (belt-and-braces beside the CHECK) |
| V011 | offerings with `department_id IS NULL OR school_id IS NULL` |
| V012 | cannot occur with `NUMERIC NOT NULL`; instead flag `flags->>'credits_nonnumeric'='true'` |
Severity per OVERVIEW §7. `hint` strings are short, actionable ("Set owner in Course Owners", "PF 2 + SF 0 ≠ 3").

---

## 6. HTTP surface (all under `/v1`, header `X-Internal-Key`)
| Method | Path | Body → Result |
|---|---|---|
| GET | `/health` (public, no `/v1`) | `{status:"ok", db:true}` (does `SELECT 1`) |
| POST | `/v1/sectioning/plan` | `{items:[{key, enrolled, cap, ratio_pct, strategy}]}` → `{items:[{key, sizes, count}]}` (pure, no DB) |
| POST | `/v1/sectioning/apply` | `ApplyReq` → `ApplyResp` |
| POST | `/v1/validate/cycle` | as §5 |

## 7. Node integration (Phase 3 owns these Node files)
- `rustPlanningProxy.js` — copy `rustMasterClassProxy.js` structure: `axios.create({baseURL: process.env.PLANNING_RUST_URL||'http://127.0.0.1:8088', timeout: 120000, headers:{'x-internal-key': process.env.PLANNING_RUST_INTERNAL_KEY}})`; exports `plan(items)`, `apply(body)`, `validate(body)`, `health()`; same `handleError` shape (status/code/rustError).
- `sectioningHandler.js`: `register('SECTIONING_APPLY', async job => { const res = await proxy.apply({...job.data, user_id: job.data.user.userId}); if (!job.data.dry_run && res.offerings_processed>0) { move cycle DEMAND_READY → SECTIONED if currently DEMAND_READY } return res; })`.
- Routes (appended under the P3 marker, **admin only**):
  - `POST /cycles/:id/sections/generate` body `{mode, offering_ids?, batches?}` → enqueue `SECTIONING_APPLY` → `202 {data:{jobId}}`
  - `POST /cycles/:id/sections/preview` same body → synchronous `apply` with `dry_run:true` → `{data: ApplyResp}` (powers the Phase 7 preview table)
  - `POST /cycles/:id/validate` body `{department_id?, rules?}` → proxies Rust validate.
  - `GET /engine/health` → `proxy.health()` (admin console shows green/red).

## 8. Build & deploy
`make build` → `target/release/rust-planning-service`; systemd unit per sample; env file at `/opt/View/AcademicPlanning/rust-planning-service/.env`; Node env `PLANNING_RUST_URL`, `PLANNING_RUST_INTERNAL_KEY` (must equal `INTERNAL_API_KEY`). Binds localhost only.

## 9. Acceptance checklist
- [ ] `cargo test` green: all golden vectors incl. **300/40 → [40,40,40,40,40,40,30,30]**, property tests, shared section-id vectors.
- [ ] Apply on a cycle with Phase 2 offerings: `ACCT201` demand 300 → 8 sections `UGSEM3A…UGSEM3H`, capacities as above.
- [ ] A single-student-count offering (demand 3) → **one** section, bare ID `UGSEM3`, capacity 3.
- [ ] Re-run `REGENERATE_UNLOCKED` after a demand change: section rows updated **in place** (`id` unchanged, faculty rows survive); a `locked` section untouched and its letter not reused.
- [ ] `dry_run` writes nothing (verify row counts + `updated_at`).
- [ ] Validation returns V001/V002/V005 correctly on a hand-crafted bad cycle.
- [ ] Node proxy returns structured errors when Rust is down (502 with `code`).
- [ ] No compile warnings (`cargo clippy -- -D warnings`).
