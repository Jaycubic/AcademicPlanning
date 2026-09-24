# PHASE 3 — Rust Microservice + Public Registration Portal
## Sports MasterClass Event — Attendance Boost Program

**Assigned to:** Engineer B
**Depends on:** Phase 1 (the database schema) must already be run.
**Delivers to:** Phase 4 (a working public registration flow that writes directly into
Phase 1's tables).

> This file is self-contained: shared context (§0–4) first — **read §3.5, §3.6, §3.7 and
> §3.8 especially carefully, they were all revised based on real answers from the product
> owner (UTR format, registration window, QR rotation, mobile-first)** — then your specific
> scope (§5). You don't need Phase 2's Node admin APIs running to build this; you only need
> Phase 1's schema applied to a dev database.

---

# Sports MasterClass Event — Attendance Boost Program
## Full Project Specification (4 Phases) — v2, all assumptions resolved

**Module:** Sports Attendance / AcademicPlanning
**Status:** Ready for team distribution — no open questions remain

---

## 0. Executive Summary

Today, a student's term-end Sports attendance is computed purely from biometric punches
(`app.sportsatt_devicelog1part1` → rebuilt into `app.sports_attendance` by
`server/service/generateSportsAttendance.js`). Students below **75%** must attend a
**MasterClass Sports Event** to earn a **+10% attendance boost** per event, applied on top
of their biometric percentage, for **one specific Sports Course they choose at
registration**. Students above 75% may still register and attend, but gain no benefit.

This is now split into **4 phases**:

| Phase | Owner | Scope | Depends on |
|---|---|---|---|
| **Phase 1** | You (runs it directly) | **Database only** — every `CREATE TABLE`, trigger, and index. Nothing else. | Nothing |
| **Phase 2** | Engineer A | Sequelize models + Admin CRUD APIs + the Boost Calculation Engine (cron service). Assumes Phase 1's tables already exist. | Phase 1 (tables must exist) |
| **Phase 3** | Engineer B | Rust microservice (`rust-masterclass-service`) + Node proxy layer + Public, **mobile-first**, no-JWT Registration Portal | Phase 1 (tables must exist) |
| **Phase 4** | You (Integrator) | Admin UI (Event setup, QR management, Registration Window settings, Registration dashboard) + wiring the boost into `SportsAttendanceDashboard.jsx` + Excel exports + navigation + end-to-end testing | Phases 2 & 3 complete |

Phase 1 is now a **pure SQL deliverable** — you run it yourself against the database, and
every other phase simply assumes the tables, triggers, and functions it creates already
exist. Nobody else writes or edits schema; Phases 2–4 are code-and-setup only.

Everything below follows the **exact conventions already used in the codebase**: Sequelize
model style, controller/route style, Chakra UI color tokens, ExcelJS export style, and the
Node↔Rust internal-proxy pattern already proven by `rust-photo-service`.

---

## 1. What Already Exists (studied, do not rebuild)

| File | Purpose |
|---|---|
| `server/config/connection.js` | Sequelize → Postgres, DB name `academicplanning`, schema `app` |
| `server/models/SportsAttendance.js` | Final computed attendance table, one row per session-punch |
| `server/models/SportsAttendanceOverride.js` | Manual A→P override audit table |
| `server/models/SportsCourseSetup.js` | Defines each course's session calendar (date/day/time_slot) |
| `server/models/SportsRegisteredStudents.js` | Which student is enrolled in which `sports_course` + `term` |
| `server/models/SportsStudentUniqueSchedule.js` | Per-student schedule JSONB |
| `server/models/SportsAttDeviceLog1Part1.js` | Raw biometric punches (`stu_num`, `punch_date`, `punch_time`, `pa`) |
| `server/service/generateSportsAttendance.js` | Cron (every 2 min, IST) that rebuilds `sports_attendance` per student, transaction-safe, override-aware |
| `server/controllers/sportsAttendanceController.js` | Dashboard queries, calendar builder, Excel exports (`exportSportsAttendance`, `exportConsolidatedSportsAttendance`), override endpoint |
| `src/pages/SportsAttendanceDashboard.jsx` | Coach/admin dashboard — calendar modal with color-coded badges |
| `src/pages/PhotoUpload.jsx` + `AcademicPlanning/rust-photo-service` | **Direct architectural template** for a public, no-JWT, ID-driven portal backed by an internal Rust microservice |

**Key conventions to copy exactly:**
- `sports_course` string format: `"SPBB101-PUTERM1A-2026/27S1-Basketball"` → parsed as `course_code-section-academic_year-sport_name`.
- `term` is a `DECIMAL` column everywhere, but is presented as a dropdown of **Term-1, Term-2, Term-3, Term-4** in the UI (numeric value `1`–`4` stored).
- `stu_num` is always `CHAR(10)`.
- Dates in the Sports module are stored as **strings** `DD-MM-YYYY` in punch/attendance tables (never native `DATE` for those), but `SportsCourseSetup.date` is a native `DATEONLY`. **The MasterClass event date is a native `DATE`** (it's a single admin-entered value, not an imported punch), consistent with `sports_course_setup.date`.
- Postgres role/owner in this environment is `jofrey` — replace with whatever the actual DB owner is if different in your environment; keep the pattern.
- Indexes: `btree ... WITH (fillfactor=100, deduplicate_items=True)` — match this on every new index.
- Routes are protected with `validateToken` from `middleware/auth.js` (AES-encrypted JWT + Redis revocation + device fingerprint) for all **admin** endpoints. Public endpoints (registration portal) bypass this entirely, exactly like `photoPortalRoutes.js`.
- The **only** two existing precedents for "public form, no admin login" are `PhotoUpload.jsx` / `photoPortalRoutes.js` / `rust-photo-service`. The new Registration Portal must follow this precedent, not invent a new one.
- Rust services live **outside** `server/`, as siblings, e.g. `AcademicPlanning/rust-photo-service`, `AcademicPlanning/rust-masterclass-service`. They bind to `127.0.0.1` only, are fronted by Node via an `X-Internal-Key` header, and Node is the only public-facing layer.
- ⚠️ **Database driver note:** `rust-photo-service` connects to a separate **MySQL** database (`studenttracking`) — that is a *different* system than the Sports module. The new `rust-masterclass-service` must connect to **Postgres** (the `academicplanning` DB, `app` schema) using `sqlx::PgPool`, **not** `sqlx::MySqlPool`. Copy the folder/file layout of `rust-photo-service`, but swap the DB driver.
- ⚠️ **This portal will be used almost exclusively on phones.** Students will open it from a text/WhatsApp link on Android Chrome or iOS Safari, not from a desktop. Every UI decision in Phase 3 and the QR/registration-window widgets in Phase 4 must be designed mobile-first, not "responsive as an afterthought." See §3.8.

---

## 2. Confirmed Answers (previously open questions — now settled)

These replace the old "Open Assumptions" section. Every phase below is written against these
final decisions:

1. **Transaction ID = UTR, not the app's own transaction ID.** Per the sample UPI receipt
   reviewed (PhonePe→GPay transfer), every UPI payment — regardless of which app the student
   or the receiving account uses — carries a standard **12-digit numeric UTR**
   (e.g. `900377772692`), distinct from an app-specific ID like PhonePe's
   `T2609241301295829097672`. The form collects the **UTR only**. See §3.5.
2. **Multiple events per visit: confirmed yes.** A student may select and register for more
   than one open MasterClass event in the same form visit (one registration row per event).
3. **Mobile-first is mandatory**, not optional polish. See §3.8.
4. **No capacity limit, ever.** The `max_capacity` column has been removed from the schema
   entirely — do not build waitlist/capacity logic anywhere.
5. **Registration Window:** the *form itself* (not individual events) is only open to
   submissions between an admin-configured `opens_at` / `closes_at` date-time. Students may
   register for **future** events within that window — the window controls whether the form
   accepts *any* submission, not which events are selectable. Admin can edit the window's
   open/close date-time at any time. See §2.5 and §3.6.
6. **Emergency Override switch:** a single immediate on/off toggle that, when ON, makes the
   form available to students **regardless of the configured window** (before it opens,
   after it closes, whenever). This is a manual admin action for emergencies, not scheduled.
7. **Fee messaging is informational only, not enforced/validated against payment amount:**
   - Regular registration window: show **"₹200"** as the fee.
   - Emergency override active: show **"₹300"** as the fee.
   - These are purely UI text so the student knows what to pay via the QR — the backend does
     **not** check the UTR against any amount.
8. **QR code management is fully independent of `sports_course` / `coach_name`.** Not
   scoped to sport or coach at all.
9. **Maximum 3 QR codes may exist at once.** Enforced at the database level with a trigger
   (Phase 1) as well as the API level (Phase 2) — defense in depth.
10. **QR codes are randomly rotated per registration**, specifically so payment load isn't
    concentrated on a single account. Every time a student reaches the payment step, one QR
    is picked at random from the active set (up to 3). The registration row stores which
    account's QR was shown (`qr_account_name`), for reconciliation. See §3.7.
11. **`event_uid` duplication is now impossible by construction.** Generation moved into a
    Postgres trigger backed by a dedicated sequence (§2.1) — no application code ever
    computes or races to produce the ID, so `MCE-T2-0001`-style IDs can never collide.

---

## 3. Core Business Logic (all phases must implement this identically)

### 3.1 Term dropdown
Fixed set, same everywhere: `Term-1`, `Term-2`, `Term-3`, `Term-4` → stored as numeric `1`–`4`
in the `term` column (matches existing `DECIMAL` convention).

```js
// shared across server + Code (e.g. server/constants/masterClassTerms.js and src/constants/masterClassTerms.js)
const MASTERCLASS_TERMS = [
  { label: 'Term-1', value: 1 },
  { label: 'Term-2', value: 2 },
  { label: 'Term-3', value: 3 },
  { label: 'Term-4', value: 4 },
];
```

### 3.2 Registration → course mapping algorithm (the "1 / 2 / 3" logic)

On the public registration form, after the student enters `stu_num`:

1. Look up **currently active** `SportsRegisteredStudents` rows for that `stu_num`
   (exclude rows whose `add_drop_date` ends in `DROPPED`, exactly like
   `exportConsolidatedSportsAttendance` already does with `droppedSet`).
2. For each active registration, compute the student's **current attendance %** the same
   way `buildSummary()` does in `sportsAttendanceController.js` (present / total), reading
   from `app.sports_attendance`.
3. Result is a list of **0–3 "eligible courses"**: `{ sports_course, attendance_pct }`.
   - **0 courses** → student has no active Sports registration this term → show a friendly
     error, registration not allowed.
   - **1 course** → `boosted_sport_course` is auto-set, no dropdown shown to the student at all.
   - **2–3 courses** → student sees a dropdown of their courses (with live % shown) and
     must pick exactly one **per event they register for**.
4. **Smart default (2–3 course case only):** when the student has already registered for
   one or more *other, still-open* MasterClass events this term, the form pre-selects
   (but does not lock) the course **not yet chosen** in any of those other registrations.
   If they manually pick a course already boosted elsewhere, show a non-blocking warning:
   *"You already used a MasterClass boost for {course} on {date}. Selecting it again will
   stack another +10% on the same course instead of covering {other course}. Continue?"*
   This satisfies the "don't want it done by accident" requirement while still allowing the
   legitimate 54%→64%→74% double-boost-same-course case for the 1-course student.
5. A student with a course already **≥ 75%** may still submit (per your requirement), but
   the UI shows a soft, dismissible notice: *"Your attendance for {course} is already
   {pct}% — attending this MasterClass is optional and gives no additional benefit."*
6. **Confirmed: a student may select and submit for more than one currently-open event in a
   single visit.** Each selected event produces its own row in
   `sports_masterclass_registrations`, each with its own `boosted_sport_course`.
7. **Future events are selectable.** As long as the registration *window* is open (§3.6),
   the student can register for any event with `status = 'ACTIVE'`, including ones dated
   further in the future than the very next one.

### 3.3 Boost calculation engine (Phase 2, `server/service/generateMasterClassAttendanceBoost.js`)

Mirrors `generateSportsAttendance.js` structurally (same `node-cron`, `isRunning` guard,
Redis `lastSync` key, per-student transaction, `waitForRebuildComplete` export) but scoped
to MasterClass:

```
For each sports_masterclass_registrations row whose event has event_date <= today:
    1. Query SportsAttDeviceLog1Part1 for stu_num where punch_date == event.event_date
       (string DD-MM-YYYY, same format already used across the module).
    2. Among matches, check punch_time falls within [event.start_time, event.end_time].
    3. Upsert into sports_masterclass_attendance_boost:
         attended = true/false, matched_punch_time = the matching punch (or null),
         boost_percentage = event.boost_percentage (default 10.00).
```

Trigger this job:
- On the same cron cadence as `generateSportsAttendance` (every 2 minutes, IST) **but only
  after** the base attendance rebuild finishes for the affected students — call
  `waitForRebuildComplete()` from `generateSportsAttendance.js` at the top of each tick to
  avoid reading a half-rebuilt `sports_attendance` base percentage.
- Also expose a manual "Recalculate Boosts" admin button (Phase 4) that calls a dedicated
  endpoint for immediate recompute after an admin edits an event's time window.

### 3.4 Final percentage shown to coaches/students

```
final_pct = base_attendance_pct (from app.sports_attendance, unchanged existing logic)
          + SUM(boost_percentage) over all app.sports_masterclass_attendance_boost rows
            WHERE stu_num = X AND boosted_sport_course = Y AND attended = true
```

No cap is applied unless product later asks for one; clamp at 100% defensively:
`Math.min(100, final_pct)`.

### 3.5 Transaction ID / UTR entry — confirmed format + JS validation rules

Based on the sample UPI receipt reviewed: the field collected must be the **UTR (UPI
Transaction Reference Number)**, a standardized **12-digit numeric** code that appears on
every UPI payment regardless of which app (PhonePe, GPay, Paytm, bank app...) was used —
unlike an app-specific "Transaction ID" (e.g. PhonePe's `T2609241301295829097672`), which is
**not** what should be collected, since coaches reconciling payments need the bank-level
UTR, not an app-internal ID.

- **Field label:** "UTR Number (12-digit)" with helper text: *"Found in your payment app
  under 'Transfer Details', labeled UTR or UPI Ref No. — NOT the app's own Transaction ID."*
- **Placeholder:** `e.g. 900377772692`
- **Validation regex:** `^\d{12}$` — exactly 12 digits, numeric only.
- Input should use `inputMode="numeric"` and `pattern="[0-9]*"` so mobile keyboards show the
  numeric pad automatically (mobile-first, §3.8).
- Live inline validation: green check once 12 digits are entered and match the pattern, red
  X with the message *"UTR must be exactly 12 digits"* otherwise — same visual language as
  the DOB/blood-group inline editor already in `PhotoUpload.jsx`.
- **Server-side (Rust, Phase 3):** reject if not exactly 12 digits. Additionally check the
  UTR isn't already used by **another student's** registration
  (`SELECT 1 FROM sports_masterclass_registrations WHERE transaction_id = $1 AND stu_num <> $2`)
  — block only cross-student duplicates; the same student re-submitting the same UTR across
  two of their own event selections in one visit is *not* possible anyway since UPI charges
  a fixed amount per transaction and the student would need to pay separately per event —
  so **do** treat the UTR as globally unique across all registrations
  (`UNIQUE (transaction_id)` at the DB level — see §2.2) and surface a clear error message
  if a duplicate is submitted: *"This UTR has already been used for a registration. If you
  paid separately for each event, use the UTR from that specific payment."*

### 3.6 Registration Window & Emergency Override

A single settings row (`app.sports_masterclass_registration_settings`, see §2.5) drives
whether the form is reachable at all:

```
form_is_open = emergency_override_active
            OR (now() BETWEEN opens_at AND closes_at)
```

- The public portal's very first call (before even asking for `stu_num`) checks this. If
  closed, show a friendly "Registration is currently closed. It reopens on {date} at
  {time}." screen instead of the ID-entry step.
- If `emergency_override_active = true`, the form is reachable no matter what `opens_at` /
  `closes_at` say, and the fee message switches to **₹300** (§2.7 above).
- Admin (Phase 4) can update `opens_at` / `closes_at` at any time via a date-time picker, and
  flip `emergency_override_active` via a single prominent switch — this must feel like an
  "immediate" action (no confirmation modal needed beyond a lightweight one, since it's
  meant for genuine emergencies), and should log who flipped it and when
  (`emergency_activated_by_username`, `emergency_activated_at`).
- Use the Postgres helper function `app.fn_masterclass_registration_is_open()` (§2.5) from
  both the Rust service and any Node admin preview, so the "is it open" logic is defined
  exactly once, at the database level, and can never drift between the two codebases.

### 3.7 QR code randomization + payment reconciliation

- Up to **3** QR codes may exist in `app.sports_masterclass_qr_codes` at once (hard cap,
  enforced by a Phase 1 trigger — see §2.4). Each one has its own `account_holder_name` and
  `upi_vpa`.
- Only rows with `is_active = true` are eligible for display (admin can deactivate an old
  one without deleting it, e.g. to temporarily pull an account out of rotation).
- **Every time a student reaches the payment step**, the Rust service picks **one QR code
  uniformly at random** from the active set and returns it (`GET
  /api/masterclass/active-qr` → now returns a random pick each call, not a single "the
  active one" like the old single-QR design).
- The chosen QR's `id` and `account_holder_name` are stored on the registration row
  (`qr_code_id`, `qr_account_name`) at submission time, **not** at display time (a student
  might see QR A, decide to submit later, and by then QR A could have been deactivated —
  always snapshot at the moment of the actual `POST /register` call, re-resolving which QR
  was actually shown from the session context passed by the frontend, or simpler: have the
  frontend send back the `qr_code_id` it was shown, and the backend just validates that ID
  is still valid/active before accepting it, falling back to a fresh random pick and telling
  the frontend to re-display if it's gone stale).
- This gives finance/admin a clean per-account reconciliation trail in the
  `MasterClassAttendance` export tab and the admin dashboard: "how much came into Account X
  vs Account Y vs Account Z."

### 3.8 Mobile-first UI — mandatory design constraint

The registration portal will be opened almost exclusively on **phone browsers** (Android
Chrome, iOS Safari). This is not "make it responsive later" — design mobile-first from the
start:

- Single-column layout throughout; no side-by-side desktop layouts that get squeezed.
- Minimum touch target size **44×44px** (Apple HIG / Material guidance) for every tappable
  element — buttons, checkboxes for event selection, radio/select for course choice.
- Primary action button (Next / Submit / Pay Confirmed) should be large, full-width, and
  ideally **sticky to the bottom of the viewport** so the student never has to hunt for it
  after scrolling through event cards.
- Numeric fields (`stu_num`, UTR) must set `inputMode="numeric"` so the phone shows a number
  pad, not the full keyboard.
- No hover-dependent interactions (tooltips-on-hover, hover-to-reveal) — everything must be
  tap-first. Any "info" hints use a tap-to-reveal `Popover`/inline expand instead.
- Test explicitly on both iOS Safari and Android Chrome — these two engines diverge on file
  input behavior, viewport units (`100vh` vs `100dvh`), and date/time input rendering, all of
  which this form uses (photo camera in `PhotoUpload.jsx` already had to work around exactly
  this — reuse those learnings).
- The QR image must render at a size that's actually legible/scannable on a phone screen if
  the student uses a *second* device to scan it — but since the far more common case is the
  student paying from the **same** phone they're filling the form on, Phase 3 should also
  provide a tappable **UPI deep link** button
  (`upi://pay?pa=<upi_vpa>&pn=<account_holder_name>&am=<fee>&cu=INR&tn=MasterClass%20Registration`)
  that launches the student's own UPI app directly, with the QR image shown alongside as a
  fallback/visual confirmation. This avoids the awkward "scan my own screen" problem mobile
  users would otherwise hit.
- Session/step state should survive an accidental screen lock or app-switch (e.g. switching
  to the UPI app to pay, then switching back) — persist the in-progress step and selections
  in `sessionStorage` (not `localStorage`, so it clears if truly abandoned) keyed by the
  portal token, so returning from the UPI app doesn't dump the student back to step 1.

---

## 4. Environment Variables Checklist

| Variable | Owner | Purpose |
|---|---|---|
| `RUST_MASTERCLASS_PORT` | Phase 3 | Default `8087` |
| `RUST_MASTERCLASS_URL` | Phase 3/4 (Node) | `http://127.0.0.1:8087/api/masterclass` |
| `RUST_INTERNAL_KEY` (reuse) or `RUST_MASTERCLASS_INTERNAL_KEY` | Phase 3 | Shared secret, Node ↔ Rust |
| `MASTERCLASS_PORTAL_JWT_SECRET` | Phase 3 | Separate from admin `JWT_SECRET`, mirrors `PHOTO_JWT_SECRET` |
| `DATABASE_URL` (Postgres form, for the Rust service) | Phase 3 | `postgres://<user>:<pass>@<host>:5432/academicplanning` — **not** the MySQL var names from `rust-photo-service`'s `.env.example` |
| `MASTERCLASS_QR_UPLOAD_DIR` | Phase 2/4 | e.g. `server/public/masterclass-qr` |

---

*This shared section (§0–4) is identical across all 4 phase files below, so each engineer
has full context without needing to read the other phases' files.*
## 5. Phase 3 — Rust Microservice + Public Registration Portal (Engineer B)

**Goal:** a complete, self-contained, no-login registration pipeline: Rust service → Node
proxy → public React form, exactly mirroring the `rust-photo-service` / `PhotoUpload.jsx`
architecture end-to-end, **designed mobile-first from the first line of CSS** (§3.8 — this
form will be opened almost exclusively on phone browsers). This phase can be developed and
demoed independently of Phase 4 (it only needs Phase 1's tables to exist).

**Assumption you can rely on:** Phase 1 has already been run in full — every table,
trigger, sequence, and function you read from or write to already exists. You never create
or alter schema in this phase.

### 5.1 Why Rust (per the original requirement)
Registration is a once-per-term burst, not a continuous workload — running it in the main
Node event loop would add sustained overhead to a process that also runs the 2-minute
attendance cron, Redis caches, and every other API in the system. A separate Rust service:
- Handles ID lookup, mapping logic, transaction-ID validation, QR randomization, and the
  write to `sports_masterclass_registrations` entirely off the Node process.
- Talks to **Postgres** (not MySQL — see the warning in §1 of the shared context) using
  `sqlx::PgPool`.
- Node only proxies requests in/out, exactly as `rustPhotoProxy.js` does today.

### 5.2 Folder structure (sibling to `rust-photo-service`, outside `server/`)

```
AcademicPlanning/
└── rust-masterclass-service/
    ├── Cargo.toml
    ├── .env.example
    ├── Makefile
    ├── deploy/
    │   └── rust-masterclass-service.service
    └── src/
        ├── main.rs                       # actix-web bootstrap, binds 127.0.0.1:8087
        ├── config.rs                     # env loader (DATABASE_URL → Postgres, INTERNAL key, JWT secret for portal tokens)
        ├── db.rs                         # sqlx::PgPool
        ├── cache.rs                      # optional Redis (student lookup caching, rate limiting)
        ├── models/
        │   ├── mod.rs
        │   ├── student.rs                # eligible-course lookup result struct
        │   ├── event.rs                  # open MasterClassEvent struct
        │   ├── qr.rs                     # QR code struct
        │   └── errors.rs
        └── handlers/
            ├── mod.rs
            ├── status.rs                 # GET  /api/masterclass/status → is registration open, current fee, window dates (§5.4 below)
            ├── lookup.rs                 # POST /api/masterclass/lookup { stu_num } → student + eligible courses + open events
            ├── register.rs               # POST /api/masterclass/register (one call per event — see §5.6)
            └── qr.rs                     # GET  /api/masterclass/active-qr → randomly picks one active QR (§5.7)
```

> No `migrations/` folder — Phase 1 already owns and has run the schema. Do not create,
> alter, or migrate any table from this service.

Port: **`8087`** (next free internal port after `rust-photo-service`'s `8086`), configurable
via `RUST_MASTERCLASS_PORT` env var, same pattern as `RUST_PHOTO_PORT`.

`Cargo.toml` — copy `rust-photo-service`'s dependency list but replace the MySQL feature
with Postgres:
```toml
[dependencies]
actix-web = "4"
sqlx = { version = "0.7", features = ["runtime-tokio-rustls", "postgres", "chrono", "bigdecimal"] }
serde = { version = "1", features = ["derive"] }
serde_json = "1"
tokio = { version = "1", features = ["full"] }
chrono = { version = "0.4", features = ["serde"] }
rand = "0.8"
tracing = "0.1"
tracing-subscriber = { version = "0.3", features = ["env-filter"] }
anyhow = "1"
dotenv = "0.15"
jsonwebtoken = "9"
num_cpus = "1"
```

`main.rs` — copy the `check_internal_key` middleware, `PayloadConfig`, `Logger`,
`Compress`, and `/health` route verbatim from `rust-photo-service/src/main.rs`; change the
scope to `/api/masterclass` and register the four handlers above.

### 5.3 Request flow overview (updated for confirmed multi-event + window rules)

```
1. GET  /api/masterclass/status
   → { is_open, opens_at, closes_at, emergency_override_active, current_fee }
   Called BEFORE showing the student anything else. If is_open = false, the
   frontend shows a "Registration is closed" screen and stops — no ID entry
   step is even rendered.

2. POST /api/masterclass/lookup  { stu_num }
   → student_name, batch, eligible_courses[], open_events[], already_registered[],
     suggested_default_course
   (Only reachable once step 1 confirms the form is open.)

3. Student selects one or MORE open_events (confirmed: multi-event registration
   allowed), and for each event with >1 eligible course, picks which course to boost.

4. GET  /api/masterclass/active-qr
   → randomly selected QR (id, account_holder_name, upi_vpa, image_url)
   Called once per payment step. Same QR is reused for all events the student is
   paying for in this visit UNLESS the student explicitly wants to re-roll — no
   requirement to re-randomize per event within one visit, but each SEPARATE visit
   gets a fresh random pick.

5. POST /api/masterclass/register   (called ONCE PER SELECTED EVENT)
   { stu_num, event_uid, boosted_sport_course, transaction_id, qr_code_id }
   → created registration row, or a friendly validation error.
```

### 5.4 `GET /api/masterclass/status` — registration window + emergency + fee

Implements §3.6 of the shared context. Query the singleton settings row directly (or call
the Postgres helper functions Phase 1 already created):

```sql
SELECT
  app.fn_masterclass_registration_is_open() AS is_open,
  opens_at, closes_at, emergency_override_active,
  app.fn_masterclass_current_fee() AS current_fee
FROM app.sports_masterclass_registration_settings WHERE id = 1;
```

Response:
```json
{
  "is_open": true,
  "opens_at": "2026-11-01T00:00:00+05:30",
  "closes_at": "2026-11-20T23:59:59+05:30",
  "emergency_override_active": false,
  "current_fee": "200.00"
}
```

If `emergency_override_active` is true, `current_fee` will already reflect `300.00` — the
frontend just displays whatever `current_fee` says, it never computes the fee itself.

### 5.5 `POST /api/masterclass/lookup` — implements §3.2 steps 1–4 of the shared context
Request: `{ "stu_num": "2023001234" }`
Response:
```json
{
  "stu_num": "2023001234",
  "student_name": "Jane Doe",
  "batch": "2023-2027",
  "eligible_courses": [
    { "sports_course": "SPBB101-PUTERM1A-2026/27S1-Basketball", "attendance_pct": 54.0 },
    { "sports_course": "SPVB101-PUTERM1A-2026/27S1-Volleyball", "attendance_pct": 65.0 }
  ],
  "open_events": [
    { "event_uid": "MCE-T2-00001", "event_name": "Dance & Yoga MasterClass", "event_date": "2026-11-14", "start_time": "16:00", "end_time": "18:00" },
    { "event_uid": "MCE-T2-00003", "event_name": "December Boost Session", "event_date": "2026-12-05", "start_time": "10:00", "end_time": "12:00" }
  ],
  "already_registered": [
    { "event_uid": "MCE-T2-00002", "boosted_sport_course": "SPBB101-PUTERM1A-2026/27S1-Basketball" }
  ],
  "suggested_default_course": "SPVB101-PUTERM1A-2026/27S1-Volleyball"
}
```
Note `open_events` includes the **future** December event alongside the nearer November one
— confirmed: as long as the registration window (§5.4) is open, students can register for
any `ACTIVE` event regardless of how far away its date is. `suggested_default_course`
implements the smart-default rule (only present when `eligible_courses.length > 1`).

### 5.6 `POST /api/masterclass/register` — one call per event the student selects
Request:
```json
{
  "stu_num": "2023001234",
  "event_uid": "MCE-T2-00001",
  "boosted_sport_course": "SPVB101-PUTERM1A-2026/27S1-Volleyball",
  "transaction_id": "900377772692",
  "qr_code_id": 2
}
```
Server-side checks (Rust, using `sqlx` against Postgres):
- Re-check `app.fn_masterclass_registration_is_open()` — never trust the frontend's earlier
  `status` call; the window could have closed mid-visit.
- `event.status = 'ACTIVE'`.
- `transaction_id` matches `^[0-9]{12}$` (also enforced by the DB `CHECK`, but validate
  early for a friendlier error message).
- `transaction_id` not already used by any registration — catch the Postgres unique
  violation on `uq_masterclass_reg_transaction_id` and return the exact message specified in
  §3.5 of the shared context.
- No existing row for `(stu_num, event_uid)` — DB unique constraint already covers this,
  catch the violation and return a friendly `409`.
- Validate `qr_code_id` still refers to an **active** QR code; if it was deactivated between
  the student loading the payment screen and submitting, pick a fresh random one, return it
  in the error response (`{ code: 'QR_STALE', new_qr: {...} }`) so the frontend can re-render
  the payment step instead of hard-failing.
- Snapshot `sport_course_1/2/3`, `pre_registration_attendance_pct` from the same
  `eligible_courses` lookup at write time.
- Snapshot `is_emergency_registration` (from the current `emergency_override_active` value)
  and `fee_charged` (from `app.fn_masterclass_current_fee()`) at the moment of this specific
  submission — **not** looked up again later, since the window/fee could change before an
  admin reconciles payments.
- Look up the QR row's `account_holder_name` and store it denormalized into
  `qr_account_name` on the registration.
- Insert row, return the created registration.

### 5.7 `GET /api/masterclass/active-qr` — random rotation (implements §3.7)
```rust
// Pseudocode
let active_qrs = sqlx::query_as!(QrCode, "SELECT * FROM app.sports_masterclass_qr_codes WHERE is_active = true")
    .fetch_all(&pool).await?;
if active_qrs.is_empty() {
    return Err(no_active_qr_configured_error);
}
let chosen = active_qrs.choose(&mut rand::thread_rng()).unwrap(); // `rand` crate, uniform random pick
```
Response includes `id`, `account_holder_name`, `upi_vpa`, and `image_url` (Node serves the
actual file statically — see §5.9). The frontend builds the UPI deep link itself from
`upi_vpa` + `account_holder_name` + the `current_fee` already fetched in step 1 (§5.4/§3.8):
```
upi://pay?pa=<upi_vpa>&pn=<account_holder_name>&am=<current_fee>&cu=INR&tn=MasterClass%20Registration
```

### 5.8 Node proxy layer (Engineer B builds this too, same PR — it's part of "public portal setup")

```
server/
├── service/
│   └── rustMasterClassProxy.js       # copy rustPhotoProxy.js pattern exactly
├── controllers/
│   └── masterClassPortalController.js
└── routes/
    └── masterClassPortalRoutes.js    # mounted BEFORE global body-parsers, same reason as photoPortalRoutes.js
```

`rustMasterClassProxy.js`: same `axios.create` base client + `x-internal-key` header
pattern as `rustPhotoProxy.js`; `RUST_MASTERCLASS_URL` env var defaulting to
`http://127.0.0.1:8087/api/masterclass`; reuse `RUST_INTERNAL_KEY` (same shared secret) or
introduce `RUST_MASTERCLASS_INTERNAL_KEY` if the team prefers per-service secrets — either
is acceptable, document the choice in `.env.example`.

Mount in `app.js` **in the same public-routes block** as `photoPortalRoutes.js` (before
`express.json()`):
```js
app.use('/api/masterclass-portal', masterClassPortalRoutes);
```

### 5.9 QR image serving
Node already serves `server/public/...` statically (same as `Images`). Have
`GET /api/masterclass-portal/active-qr` return an `image_url` like
`/masterclass-qr/qr-2.jpg` that resolves against the existing static file middleware — no
new static-serving setup needed, just drop uploaded QR images (Phase 2 writes them,
Phase 4's admin UI uploads them) into the folder already exposed.

### 5.10 Public React form — `src/pages/MasterClassRegistration.jsx`

Built from `PhotoUpload.jsx` as the direct template, but **mobile-first per §3.8 of the
shared context — read that section before writing any CSS.** Concretely:

- Same `StepIndicator` component pattern → steps: **Verify ID → Select Event(s) & Course →
  Pay & Confirm → Done**.
- Same Chakra UI + `@heroicons/react/24/outline` stack, same color tokens (`#1e3a8a` →
  `#2563EB` gradient header, `#f2c14e` gold accent border) so it looks like part of the same
  system — but laid out **single-column, full-width, mobile viewport first**, with desktop
  simply being "the same single column, centered, with max-width" rather than a distinct
  desktop layout.
- **Step 0 (new):** before the ID-entry step even renders, call
  `GET /api/masterclass-portal/status`. If `is_open = false`, render a closed-state screen:
  *"Registration is currently closed. It reopens on {opens_at, formatted}."* — no ID field
  shown at all. Skip straight past this if `emergency_override_active = true`.
- Step 2 renders the `eligible_courses` dropdown **only if more than 1**, otherwise shows a
  static "Your attendance will be improved for: {course}" line (§3.2 step 3).
- Step 2 lists **all** `open_events` as selectable cards with checkboxes (confirmed:
  multi-select), each showing date/time/venue, sized as large tap targets (§3.8 — minimum
  44×44px), stacked vertically.
- Step 3 shows: the **fee** pulled from step 0's `current_fee` (₹200 or ₹300, purely
  informational per §3.6/§2.7), the active QR image from `GET
  /api/masterclass-portal/active-qr`, a large tappable **"Pay with UPI App"** button using
  the deep link from §5.7, and the UTR input with the exact validation rules from §3.5
  (`inputMode="numeric"`, live green-check/red-X, 12-digit enforcement, helper text
  distinguishing UTR from the app's own transaction ID).
- Persist in-progress step + selections to `sessionStorage` keyed by a per-visit token, so
  switching to the UPI app to pay and back doesn't reset the form (§3.8, last bullet).
- New service file `src/services/masterClassPortalService.js`, same shape as
  `photoPortalService.js` (`getStatus()`, `lookupStudent()`, `getActiveQr()`,
  `registerForEvent()` — called once per selected event, sequentially, showing per-event
  progress if more than one is selected).
- Register the public route in `src/App.jsx` **outside** the `ProtectedRoute` wrapper, next
  to `/PhotoUpload`:
  ```jsx
  const MasterClassRegistration = lazy(() => import('./pages/MasterClassRegistration'))
  ...
  <Route path="/MasterClassRegistration" element={<MasterClassRegistration />} />
  ```

### 5.11 Definition of done for Phase 3
- `rust-masterclass-service` runs standalone on `127.0.0.1:8087`, `/health` returns `200`.
- Toggling `emergency_override_active` (directly in the DB, since Phase 4's admin switch
  doesn't exist yet at this point) visibly opens/closes the form via `/status`.
- A student can visit `/MasterClassRegistration` **on an actual phone** (not just desktop
  Chrome dev-tools device emulation — test on a real Android and a real iOS device before
  calling this done), enter a real `stu_num`, see correct eligible courses + multiple open
  events, select more than one event, pay via the UPI deep link or QR, enter a 12-digit UTR,
  and successfully submit registrations for all selected events.
- Submitting a duplicate UTR (same student retrying, or manually testing with a UTR already
  in the table) is rejected with the friendly message, not a raw DB error.
- Reused a QR that's since been deactivated correctly triggers the `QR_STALE` re-pick flow
  instead of a hard failure.
