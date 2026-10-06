# PHASE 14 — Flexible Sectioning: Split Plans + the "Split Designer" (sliders & draggable dividers)

**Owner:** Member A (Rust + Node) and Member C (UI)  **Needs:** P12 merged  **Independent of:** P13
**Why:** the client likes the default calculation (300 @ 40 → 40×6 + 30 + 30) but wants **freedom** — e.g. 111 students as **37 + 37 + 37**, or 300 students as nine balanced sections of ~33 — without typing section sizes by hand. This phase keeps the default rules and adds a **mathematically guaranteed** designer: whatever the user drags, the sizes always add up to the number of students.

> **Antigravity prompt header:** *Implement the split-plan model, the shared math (JS and Rust must pass the same vector file), the Rust apply changes, the extended resplit API, and the Split Designer UI. The math section (§2) is normative — do not "improve" it. Rust is authoritative; the browser computes the same numbers locally only for instant slider feedback.*

---

## 1. Concepts
- **N** = students still to place in an offering = `demand_count − Σ enrolled of preserved sections` (preserved = `locked` or `MANUAL`). Everything below is about splitting **N**.
- **Section size** = students planned in a section. **Capacity** (seats) = size + `headroom` (default 0). Today's behaviour (`capacity = size`) is the default.
- **Split plan** — a per-offering instruction, three kinds:

| `mode` | JSON | Meaning |
|---|---|---|
| `TARGET_SIZE` | `{"mode":"TARGET_SIZE","size":37,"balance":"EVEN","headroom":0}` | "No section larger than 37". `balance`: `EVEN` (equal-as-possible) or `FILL_THEN_REBALANCE` (today's rule, with the cycle's min tail ratio). |
| `SECTION_COUNT` | `{"mode":"SECTION_COUNT","count":8,"headroom":0}` | "Exactly 8 sections", equal-as-possible. |
| `CUSTOM` | `{"mode":"CUSTOM","sizes":[40,40,35,35,30,30,30,30],"headroom":0}` | Exact list (made by dragging dividers). |

- **Precedence at sectioning time:** offering `split_plan` → course/area/batch **policy** (`capacity`=target size, `balance`) → **cycle** default (strategy, capacity, min tail). Unchanged otherwise (locked/manual sections preserved, IDs, letters).
- **Rules (policies) never contain `CUSTOM`** — only `TARGET_SIZE` (+balance). `SECTION_COUNT`/`CUSTOM` are per-offering because they depend on N.

---

## 2. The math (normative; all integer arithmetic)

Let `div` = integer division, `mod` = remainder, `ceil(a/b) = (a + b − 1) div b`.

1. **`evenSizes(N, k)`** (requires `1 ≤ k ≤ N`): `base = N div k`, `extra = N mod k`; return `extra` sections of `base+1` followed by `k−extra` sections of `base`. (Always sums to N; max−min ≤ 1.)
2. **`TARGET_SIZE`, `EVEN`:** `k = ceil(N / size)`; return `evenSizes(N, k)`. *Property:* every section ≤ `size` (because `ceil(N/ceil(N/size)) ≤ size`).
3. **`TARGET_SIZE`, `FILL_THEN_REBALANCE`:** the existing `plan_sizes(N, size, min_tail_ratio)` (Phase 3 §3.1) — unchanged.
4. **`SECTION_COUNT(k)`:** `evenSizes(N, k)`; error if `k < 1` or `k > N`.
5. **`CUSTOM(sizes)`:** valid iff every size ≥ 1 and `Σ sizes == N`; otherwise **stale** (see §4.3).
6. **Bounds** `kBounds(N, minSize, maxSize)`: `kMin = ceil(N / maxSize)`; `kMax = max(kMin, N div minSize)`; if `N == 0` → `(0,0)`; if `N < minSize` → `(1,1)`.
7. **Dividers ↔ sizes:** boundaries `b_i = Σ_{j≤i} size_j` (0 < b_1 < … < b_{k−1} < N). `sizes_i = b_i − b_{i−1}` with `b_0 = 0`, `b_k = N`. Moving divider *i* by `d` changes **only** `size_i` and `size_{i+1}` (`+d`, `−d`), clamped so both stay `≥ minSize` — **the sum can never change.**
8. **Stats:** `count`, `min`, `max`, `spread = max − min`, `avg = N / k` (1 decimal), `seats = Σ(size + headroom)`, `utilisation = N / seats`, `emptySeats = seats − N`.

### Shared test vectors — `server/service/planning/__fixtures__/split_vectors.json` (Node, Rust and UI all read it)
```json
{ "sizes": [
  {"n":111,"plan":{"mode":"TARGET_SIZE","size":37,"balance":"EVEN"},"expect":[37,37,37]},
  {"n":111,"plan":{"mode":"TARGET_SIZE","size":40,"balance":"EVEN"},"expect":[37,37,37]},
  {"n":300,"plan":{"mode":"TARGET_SIZE","size":35,"balance":"EVEN"},"expect":[34,34,34,33,33,33,33,33,33]},
  {"n":300,"plan":{"mode":"TARGET_SIZE","size":40,"balance":"EVEN"},"expect":[38,38,38,38,37,37,37,37]},
  {"n":300,"plan":{"mode":"TARGET_SIZE","size":40,"balance":"FILL_THEN_REBALANCE"},"min_tail_pct":75,"expect":[40,40,40,40,40,40,30,30]},
  {"n":300,"plan":{"mode":"SECTION_COUNT","count":8},"expect":[38,38,38,38,37,37,37,37]},
  {"n":7,"plan":{"mode":"SECTION_COUNT","count":7},"expect":[1,1,1,1,1,1,1]},
  {"n":5,"plan":{"mode":"TARGET_SIZE","size":40,"balance":"EVEN"},"expect":[5]},
  {"n":0,"plan":{"mode":"TARGET_SIZE","size":40,"balance":"EVEN"},"expect":[]},
  {"n":100,"plan":{"mode":"CUSTOM","sizes":[60,40]},"expect":[60,40]},
  {"n":100,"plan":{"mode":"CUSTOM","sizes":[60,30]},"expect":"STALE"},
  {"n":10,"plan":{"mode":"SECTION_COUNT","count":11},"expect":"ERROR"} ],
  "bounds": [
  {"n":300,"min":10,"max":40,"expect":[8,30]},
  {"n":300,"min":10,"max":75,"expect":[4,30]},
  {"n":111,"min":10,"max":40,"expect":[3,11]},
  {"n":6,"min":10,"max":40,"expect":[1,1]},
  {"n":0,"min":10,"max":40,"expect":[0,0]} ],
  "divider_moves": [
  {"sizes":[40,40,40],"i":1,"d":5,"min":10,"expect":[45,35,40]},
  {"sizes":[40,40,40],"i":1,"d":-50,"min":10,"expect":[10,70,40]},
  {"sizes":[40,40,40],"i":2,"d":50,"min":10,"expect":[40,70,10]} ] }
```
(`divider_moves`: `i` is the 1-based divider **between section *i* and section *i+1***. The move is clamped so both neighbours stay ≥ `min`; the total never changes. Every row in this file was verified by script before publishing.)

---

## 3. Data (migration `server/db/planning/006_split_plan.sql`, idempotent)
```sql
ALTER TABLE app.plan_offering      ADD COLUMN IF NOT EXISTS split_plan JSONB;
ALTER TABLE app.plan_course_policy ADD COLUMN IF NOT EXISTS balance TEXT
  CHECK (balance IS NULL OR balance IN ('EVEN','FILL_THEN_REBALANCE'));
```
Update models `PlanOffering` (+`split_plan: JSONB`) and `PlanCoursePolicy` (+`balance`). Cycle config additions (in `planningConfig.js`, validated): `section_size_limits: {min: 10, max: 150}` (UI slider limits; **engine still allows any size ≥ 1**), `default_headroom: 0`.

---

## 4. Backend

### 4.1 Rust (`rust-planning-service`, port **8078**)
- **New** `src/engine/split.rs` (pure): `enum SplitPlan {TargetSize{size,balance,headroom}, SectionCount{count,headroom}, Custom{sizes,headroom}}` (serde tagged by `mode`); `fn sizes_for(plan:&SplitPlan, n:u32, min_tail_pct:u32) -> Result<Vec<u32>, SplitError>` where `SplitError::{Stale, Invalid(String)}`; `even_sizes`; `k_bounds`. Implement §2 exactly.
- `src/engine/sectioning.rs`: unchanged (`plan_sizes` is reused for `FILL_THEN_REBALANCE`).
- `src/dto.rs`: `PlanItem` for `/v1/sectioning/plan` gains `plan: Option<SplitPlan>`; response items gain `stats`.
- `src/apply.rs` per offering: `plan = offering.split_plan ?? policy-derived TargetSize{size: resolved_capacity, balance: policy.balance ?? cycle strategy} ?? cycle default`. Load query adds `o.split_plan` and `p.balance` (policy resolution as `capacity::resolve`, which now returns `(capacity, source, balance)`).
  - `Stale` (CUSTOM sum ≠ N): **leave the offering's sections untouched**, push warning `CUSTOM_SPLIT_STALE {offering_id, n, sum}` and set `flags.needs_resection=true`.
  - `Invalid` (e.g. count > N): skip + warning `SPLIT_PLAN_INVALID`.
  - `capacity` of a section = `size + headroom` when `section_capacity_mode=='SIZE'` (default), else the resolved capacity.
- `tests/split_vectors.rs`: loads `../server/service/planning/__fixtures__/split_vectors.json`, asserts every row (use `include_str!` with `CARGO_MANIFEST_DIR`). Property test: for `n in 0..=1000`, `k in 1..=min(n,60)` → `Σ = n`, `max−min ≤ 1`; for `size in 1..=80` → all ≤ size.
- `cargo test` + `cargo clippy -- -D warnings` clean.

### 4.2 Node
**New** `server/service/planning/splitMath.js` — JS port of §2 (`evenSizes`, `sizesFor`, `kBounds`, `moveDivider`, `stats`) used for **request validation** and as the reference for the UI port. `__tests__/splitMath.test.js` iterates the vector file.

**Extended API (P4 §3.3 `POST /offerings/:id/resplit`)** — new body (old keys still accepted):
```json
{ "plan": { "mode":"CUSTOM", "sizes":[40,40,35,35,30,30,30,30], "headroom":0 },
  "scope": "OFFERING",                    // OFFERING (default) | COURSE | AREA | BATCH   (rules only; see below)
  "preview": true,
  "expected_updated_at": "…" }
```
- `scope:'OFFERING'`: any `plan.mode`. Apply → `UPDATE plan_offering SET split_plan=:plan` then Rust `apply {mode:'REGENERATE_UNLOCKED', offering_ids:[id]}` (sync).
- `scope: COURSE|AREA|BATCH`: `plan.mode` must be `TARGET_SIZE` (400 `RULE_NEEDS_TARGET_SIZE` otherwise). Upserts `plan_course_policy` (`course_code` / `area` / `batch` scope, `capacity=plan.size`, `balance`) and clears `split_plan` on the affected offerings **only if** `clear_offering_plans:true` is passed. Then applies to affected offerings: ≤ 20 → sync; else `202 {jobId}` via `SECTIONING_APPLY` (`offering_ids`).
- **Preview** (no writes): returns
```json
{ "n_total":300, "preserved":[{"section_pk":9,"section_id":"UGSEM3A","size":40,"locked":true}], "n_remaining":260,
  "plan": {…}, "sizes":[…], "section_ids":["UGSEM3B",…], "stats":{"count":8,"min":37,"max":38,"spread":1,"avg":37.5,"seats":300,"utilisation":1,"empty_seats":0},
  "warnings":[ {"code":"OVER_ROOM_LIMIT","message":"A section of 75 exceeds the largest classroom (60)."}, {"code":"BELOW_MIN_SIZE"}, {"code":"CUSTOM_SPLIT_STALE"} ],
  "will_create":n,"will_update":n,"will_cancel":n }
```
  Computed by `rustPlanningProxy.plan` (authoritative) + `sectionIdBuilder` (letters skip preserved ones).
- **New** `GET /offerings/:id/split-context` → `{ n_total, n_remaining, preserved:[…], limits:{min,max,largest_room}, current_plan|null, resolved:{capacity, capacity_source, balance, strategy}, default_sizes:[…] }`. `largest_room` = max parsable integer of `classroom_master.capacity` (TEXT → `NULLIF(regexp_replace(capacity,'[^0-9]','','g'),'')::int`), or `null`.
- Validation errors (400): `PLAN_INVALID` (mode/fields), `PLAN_COUNT_TOO_LARGE`, `PLAN_SIZE_RANGE` (size 1..1000), `PLAN_SUM_MISMATCH` (CUSTOM).
- Audit: `RESPLIT` with `before/after split_plan`.
- **`readiness.SECTIONING`:** an offering with `CUSTOM_SPLIT_STALE` counts as `needs_resection`.
- **Policies endpoints (P1 §7):** `PUT /cycles/:id/policies` accepts optional `balance` per row (validated).

---

## 5. UI — Split Designer (Member C)

### 5.1 Files
```
src/utils/planning/splitMath.js                 (JS port of §2; tested with the same vector file copied to __fixtures__/split_vectors.json)
src/components/planning/grid/split/
   SplitDesigner.jsx        (the whole designer; props below)
   DividerBar.jsx           (segmented bar + multi-thumb RangeSlider)
   SplitCountControls.jsx   (Sections slider + Size slider, linked)
   SplitStats.jsx           (stat tiles & warnings)
   SplitSizeTable.jsx       (numeric editing fallback + per-section IDs)
   ScopeSelector.jsx        (This offering / This course (all batches) / This area / This batch)
src/components/planning/grid/ResplitModal.jsx   (EDIT: host the designer; keep existing props/entry points)
src/components/planning/console/SettingsTab.jsx (EDIT: strategy block, §5.4)
src/components/planning/console/PoliciesTab.jsx (EDIT: Balance column + target size example)
src/components/planning/console/SplitExample.jsx(NEW: "Try it with N students" mini-calculator)
src/services/planning/gridService.js            (EDIT: resplit(id,body) new body, splitContext(id))
```
No new npm dependency: use **Chakra v2 `RangeSlider`** (`RangeSliderTrack`, `RangeSliderFilledTrack`, `RangeSliderThumb index={i}`) and `Slider`.

### 5.2 `SplitDesigner` props & state
`props: { total (n_total), preserved[], limits{min,max,largest_room}, initialPlan, resolved{capacity,balance}, idPreview(sizes) → string[], onChange(plan, sizes, stats), disabled }`.
State: `mode` (`COUNT` | `SIZE` | `CUSTOM`), `k`, `size`, `balance`, `headroom`, `sizes[]`. Local math from `splitMath.js` (instant); a debounced (400 ms) call to the **preview** endpoint refreshes `section_ids`, `warnings`, `will_create/update/cancel` and **overrides** local `sizes` if they ever differ (show a subtle "adjusted by server").

### 5.3 Layout & behaviour (top to bottom)
1. **Header facts:** "ACCT201 · UGLE2026 · Sem-3 — **300 students** to place" (+ *Preserved: 1 locked section of 40 → 260 left* when applicable).
2. **Two linked sliders** (`SplitCountControls`):
   - **Number of sections** — Slider from `kMin` to `kMax` (§2.6). Dragging sets `mode='COUNT'`, `k`, `sizes=evenSizes(N,k)`; the size slider thumb moves to `ceil(N/k)`.
   - **Students per section (max)** — Slider from `limits.min` to `limits.max`. Dragging sets `mode='SIZE'`, `size`, `k=ceil(N/size)`, `sizes` per `balance`; the count slider moves to `k`.
   - Both have numeric inputs and ←/→ (±1) / Shift+←/→ (±5). Tick labels; the **default rule's result** is marked on the track ("default: 8 sections").
   - **Balance** radio (`Equal sections` | `Full sections + smaller last`) visible in `SIZE` mode.
3. **Segmented bar (`DividerBar`)** — a bar representing all N students: one coloured segment per section (labelled with its size and ID, e.g. `37 · UGSEM3A`), preserved sections drawn **hatched/non-draggable** at the start. A Chakra `RangeSlider` with `k−1` thumbs over `0..N` sits on the bar (`minStepsBetweenThumbs = limits.min`, step 1). Dragging a thumb applies §2.7 (only the two neighbouring sections change; the others are fixed) and sets `mode='CUSTOM'`. A **Reset to even** button restores `evenSizes(N,k)`. For `k > 20` the draggable bar is replaced by the numeric table (§5.3-5) with a note.
4. **Stats strip (`SplitStats`):** tiles *Sections*, *Smallest–Largest*, *Average*, *Seats / Empty seats*, *Fill %*. Colour rules: spread ≤ 1 → green "Balanced"; any size > `limits.largest_room` → red "Larger than the biggest classroom (60)"; any size < `limits.min` → orange; size > resolved default capacity → blue note "above the course's usual class size".
5. **`SplitSizeTable`:** rows `Section · ID · Students [− n +] · Seats`, each stepper changes the size and **auto-balances the next section** (same two-neighbour rule; last row adjusts the previous one) so Σ stays N; typing a value that cannot be satisfied is rejected inline.
6. **Headroom** (optional, collapsed): "Extra seats per section: [0]".
7. **Scope (`ScopeSelector`):** radio — *Only this offering* (default) · *This course in all batches* · *All courses of this area* · *All courses of this batch*. Choosing a rule scope restricts the plan to `TARGET_SIZE` (the designer disables `COUNT/CUSTOM` and shows "Rules apply as a maximum section size") and shows the **affected offerings count** (from a lightweight `GET /cycles/:id/offerings?...&limit=1` meta).
8. **Footer:** **Cancel** · **Apply split** (primary). Apply posts `resplit {plan, scope, preview:false}`; on `202` show `JobProgress`; success toast "Created 9 sections (UGSEM3A–I)". `STALE` → reload designer; `ENGINE_DOWN` → alert.
9. Accessibility: every thumb has `aria-label="Divider between section 3 and 4"` and `aria-valuetext="37 and 37 students"`; live region announces "Section sizes: 37, 37, 37. Total 111."

### 5.4 Settings & Policies (cycle-level flexibility)
- **Settings → Sectioning** card (replace the 2-radio block):
  - *Default method* select: **Equal sections** (`EVEN`) · **Full sections + balanced last** (`FILL_THEN_REBALANCE`, default).
  - *Preferred maximum section size* slider (10–150, default 40) = `default_capacity`.
  - *Smallest acceptable last section* slider (50 %–100 %, default 75 %) = `min_tail_ratio` (shown only for the FILL method).
  - **`SplitExample`**: input "Try with [300] students" → live line "→ 40 × 6 + 30 × 2 (8 sections)", with the same preview math (local `splitMath`).
  - Helper text: *"You can still choose a different split for any single course in the Planning Grid → Offerings → Re-split."*
  - Section limits (`config.section_size_limits`) as two number inputs (advanced, collapsed).
- **Capacity Policies**: add **Method** column (`Equal` / `Fill` / "—" = cycle default); capacity header renamed "Max section size"; row hover → `SplitExample`.

### 5.5 Entry points
Grid → Offerings view → row ⋯ **Re-split…** (exists) and double-click on the *Sections* cell → opens designer; Sections view row menu **Re-split offering…**. **Bulk:** select several offerings → **Set split rule…** opens the designer in rule mode with a sample N input (no preview of exact sizes), scope fixed to "selected offerings" (applies per-offering `TARGET_SIZE` plans).

---

## 6. Tests
- **Vectors:** Rust, Node, and UI tests all load the same `split_vectors.json` and pass every row (incl. `STALE`/`ERROR` rows).
- Rust property tests (§4.1). Node: `resplit` validation matrix (every 400 code), scope RULE restrictions, precedence (split_plan > policy > cycle). UI: `splitMath` vectors; `DividerBar` — simulate moving a thumb: sum stays N and neighbours clamp to `min`; `SplitDesigner` — count slider 3 → sizes `[37,37,37]` for N=111; size slider 35 for N=300 → 9 sections; switching to CUSTOM then `Reset to even`.
- Integration: set `CUSTOM [40,40,40,40,40,40,35,25]` on a 300-student offering → apply → 8 sections with those exact sizes and IDs `UGSEM3A–H`; then change demand to 310 and re-run sectioning → offering flagged `CUSTOM_SPLIT_STALE`, sections untouched, readiness shows "needs re-section".

## 7. Acceptance checklist
- [ ] All shared vectors pass in Rust, Node and UI.
- [ ] Dragging any divider can never produce a total ≠ N (fuzz test: 1,000 random moves).
- [ ] 111 students: *Sections slider = 3* gives **37 + 37 + 37**; *size slider 40* gives the same.
- [ ] 300 students: default rule still gives **40×6 + 30 + 30**; size 35 gives nine sections (34×3, 33×6).
- [ ] A course-level rule ("max 25") applies to all batches of that course after one click, with a job when > 20 offerings.
- [ ] Locked/manual sections are untouched and shown hatched in the bar.
- [ ] Settings no longer shows two bare radio buttons; the example calculator matches the engine's real output.
- [ ] Rust on **8078**; `cargo test` and `clippy -D warnings` clean.
