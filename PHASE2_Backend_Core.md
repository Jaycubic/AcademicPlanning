# PHASE 2 — Backend Core: Models, Admin APIs, Boost Engine
## Sports MasterClass Event — Attendance Boost Program

**Assigned to:** Engineer A
**Depends on:** Phase 1 (the database schema) must already be run — you build against it,
you never create or alter tables yourself.
**Delivers to:** Phase 4 (working admin APIs + boost engine); Phase 3 only needs Phase 1's
tables directly, not your APIs.

> This file is self-contained: shared context (§0–4) first, then your specific scope (§5).
> The companion files for Phase 1, 3 and 4 cover the rest — you don't need them to do your
> job, but the schema they all reference (§5 of `PHASE1_Database.md`) is the same schema
> your Sequelize models map onto, so keep that file handy for the exact column list.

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
## 5. Phase 2 — Backend Core: Models, Admin APIs, Boost Engine (Engineer A)

**Goal:** everything needed for the data layer's Node side and the admin-side management
APIs to work via Postman/curl, with **no** frontend and **no** Rust service involved.

**Assumption you can rely on:** Phase 1 has already been run in full. Every table, trigger,
sequence, and function described below already exists in the database — you are writing
Sequelize models and controllers **against** them, not creating them. If you need the exact
column list for any table, it's in §5 of `PHASE1_Database.md` (also summarized inline below
wherever it affects your code, e.g. the `event_uid` trigger behavior in §5.2.2).

### 5.1 Files to create

```
server/
├── models/
│   ├── SportsMasterClassEvent.js
│   ├── SportsMasterClassRegistration.js
│   ├── SportsMasterClassAttendanceBoost.js
│   ├── SportsMasterClassQrCode.js
│   └── SportsMasterClassRegistrationSettings.js
├── controllers/
│   ├── sportsMasterClassEventController.js          # admin CRUD for events
│   ├── sportsMasterClassRegistrationController.js    # admin: list/search registrations, per-event/per-batch counts
│   ├── sportsMasterClassQrCodeController.js          # admin: upload/activate/deactivate/list/delete QR codes (max 3)
│   └── sportsMasterClassSettingsController.js        # admin: get/update registration window, toggle emergency override
├── routes/
│   ├── sportsMasterClassEventRoutes.js
│   ├── sportsMasterClassRegistrationRoutes.js
│   ├── sportsMasterClassQrCodeRoutes.js
│   └── sportsMasterClassSettingsRoutes.js
└── service/
    └── generateMasterClassAttendanceBoost.js         # cron engine, see §3.3
```

Mount in `server/app.js` next to the existing Sports routes (same block, same style as the
current `/api/sports-attendance` etc. registrations):

```js
const sportsMasterClassEventRoutes = require('./routes/sportsMasterClassEventRoutes.js');
const sportsMasterClassRegistrationRoutes = require('./routes/sportsMasterClassRegistrationRoutes.js');
const sportsMasterClassQrCodeRoutes = require('./routes/sportsMasterClassQrCodeRoutes.js');
const sportsMasterClassSettingsRoutes = require('./routes/sportsMasterClassSettingsRoutes.js');
...
app.use('/api/sports-masterclass-events', sportsMasterClassEventRoutes);
app.use('/api/sports-masterclass-registrations', sportsMasterClassRegistrationRoutes);
app.use('/api/sports-masterclass-qr', sportsMasterClassQrCodeRoutes);
app.use('/api/sports-masterclass-settings', sportsMasterClassSettingsRoutes);
```

And start the cron alongside the existing one wherever `startCronJob()` from
`generateSportsAttendance.js` is currently started (search `app.js`/`server.js` for that
call and add `startMasterClassBoostCronJob()` right after it).

### 5.2 Sequelize models — follow `SportsAttendance.js` / `SportsAttendanceOverride.js` exactly

Same header comment style, `schema: 'app'`, `underscored: true`, `timestamps: true`, and an
`indexes: []` block mirroring the SQL indexes already created by Phase 1.

#### 5.2.1 `SportsMasterClassEvent.js`

```js
// server/models/SportsMasterClassEvent.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const SportsMasterClassEvent = sequelize.define('sports_masterclass_events', {
  id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
  event_uid: { type: DataTypes.STRING(20), allowNull: true, unique: true }, // DB trigger fills this in — never set it yourself
  event_name: { type: DataTypes.STRING(150), allowNull: false },
  term: { type: DataTypes.DECIMAL, allowNull: false },
  event_date: { type: DataTypes.DATEONLY, allowNull: false },
  start_time: { type: DataTypes.TIME, allowNull: false },
  end_time: { type: DataTypes.TIME, allowNull: false },
  venue: { type: DataTypes.STRING(150), allowNull: true },
  boost_percentage: { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: 10.0 },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'ACTIVE' },
  notes: { type: DataTypes.TEXT, allowNull: true },
  created_by_user_id: { type: DataTypes.INTEGER, allowNull: false },
  created_by_username: { type: DataTypes.STRING(100), allowNull: false },
}, {
  schema: 'app',
  tableName: 'sports_masterclass_events',
  timestamps: true,
  underscored: true,
  indexes: [
    { name: 'ix_masterclass_events_term', fields: ['term'] },
    { name: 'ix_masterclass_events_date', fields: ['event_date'] },
    { name: 'ix_masterclass_events_status', fields: ['status'] },
  ],
});

module.exports = SportsMasterClassEvent;
```

> ⚠️ **Important:** `event_uid` is generated by the Phase 1 database trigger
> (`trg_masterclass_event_uid`), not by your code. On `create()`, leave `event_uid`
> undefined in the payload — Postgres fills it in during the insert. Sequelize won't know
> the value until you re-fetch, so either use `{ returning: true }` (Sequelize + `pg` support
> `RETURNING *` automatically on `create()`) and read `instance.event_uid` straight off the
> returned instance, or call `.reload()` immediately after create if you see it come back
> `null` in your Sequelize version.

#### 5.2.2 `SportsMasterClassRegistration.js`

Map 1:1 to §5.2's columns from `PHASE1_Database.md`: `event_uid`, `stu_num`,
`student_name`, `batch`, `sport_course_1/2/3`, `boosted_sport_course`,
`pre_registration_attendance_pct`, `transaction_id` (STRING(12)), `qr_code_id`,
`qr_account_name`, `is_emergency_registration` (BOOLEAN), `fee_charged` (DECIMAL(6,2)),
`submitted_at`. Note the DB-level `CHECK (transaction_id ~ '^[0-9]{12}$')` and
`UNIQUE (transaction_id)` — your controller should catch both the Postgres unique-violation
(`error.name === 'SequelizeUniqueConstraintError'`) and the check-violation and translate
them into the friendly messages specified in §3.5, rather than leaking a raw Postgres error
to the (Phase 3) caller.

#### 5.2.3 `SportsMasterClassAttendanceBoost.js`

Map 1:1 to §5.3's columns. This table is written almost exclusively by
`generateMasterClassAttendanceBoost.js` (§5.5 below), not by admin CRUD — the controller
you build for it is read-only (used by Phase 4's dashboard and exports).

#### 5.2.4 `SportsMasterClassQrCode.js`

Map 1:1 to §5.4's columns: `label`, `account_holder_name`, `upi_vpa`, `image_path`,
`is_active`, `uploaded_by_user_id`, `uploaded_by_username`. No `term` scoping, no
`sport_course`/`coach_name` scoping — confirmed fully independent (§2.8 of the shared
context).

#### 5.2.5 `SportsMasterClassRegistrationSettings.js`

Singleton model — Phase 1 seeded exactly one row with `id = 1`. Your controller should
always `findByPk(1)` and `update()`, never `create()` a new row (the DB `CHECK (id = 1)`
constraint would reject it anyway, but fail fast in the controller with a clear error if
someone tries).

```js
// server/models/SportsMasterClassRegistrationSettings.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/connection');

const SportsMasterClassRegistrationSettings = sequelize.define('sports_masterclass_registration_settings', {
  id: { type: DataTypes.INTEGER, primaryKey: true, defaultValue: 1 },
  opens_at: { type: DataTypes.DATE, allowNull: false },
  closes_at: { type: DataTypes.DATE, allowNull: false },
  regular_fee: { type: DataTypes.DECIMAL(6, 2), allowNull: false, defaultValue: 200.0 },
  emergency_fee: { type: DataTypes.DECIMAL(6, 2), allowNull: false, defaultValue: 300.0 },
  emergency_override_active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  emergency_override_note: { type: DataTypes.STRING(255), allowNull: true },
  emergency_activated_by_user_id: { type: DataTypes.INTEGER, allowNull: true },
  emergency_activated_by_username: { type: DataTypes.STRING(100), allowNull: true },
  emergency_activated_at: { type: DataTypes.DATE, allowNull: true },
  updated_by_user_id: { type: DataTypes.INTEGER, allowNull: true },
  updated_by_username: { type: DataTypes.STRING(100), allowNull: true },
}, {
  schema: 'app',
  tableName: 'sports_masterclass_registration_settings',
  timestamps: true,
  underscored: true,
});

module.exports = SportsMasterClassRegistrationSettings;
```

### 5.3 Admin API contract (protected by `validateToken`, same as all other Sports routes)

| Method | Route | Purpose |
|---|---|---|
| `POST` | `/api/sports-masterclass-events` | Create event (`event_uid` comes back auto-filled) |
| `GET` | `/api/sports-masterclass-events` | List/paginate/filter by term/status/date range |
| `GET` | `/api/sports-masterclass-events/:event_uid` | Single event detail |
| `PUT` | `/api/sports-masterclass-events/:event_uid` | Edit (block edits once `status = CLOSED`) |
| `PATCH` | `/api/sports-masterclass-events/:event_uid/status` | Close/cancel an event |
| `GET` | `/api/sports-masterclass-registrations` | List/paginate, filters: `event_uid`, `batch`, `sports_course`, `search` |
| `GET` | `/api/sports-masterclass-registrations/summary` | Per-event, per-batch registration counts (dashboard cards) |
| `POST` | `/api/sports-masterclass-registrations/:id/recalculate-boost` | Force a single registration's boost recompute |
| `GET` | `/api/sports-masterclass-qr` | List all (up to 3) QR codes |
| `POST` | `/api/sports-masterclass-qr` | Upload new QR (multipart, memory storage like `photoPortalRoutes.js`'s `multer.memoryStorage()`); **before** attempting the insert, `SELECT COUNT(*)` and return a friendly `400` if already at 3, so the admin never sees the raw Postgres trigger exception from §5.4 |
| `PATCH` | `/api/sports-masterclass-qr/:id/toggle-active` | Activate/deactivate a QR (does **not** deactivate the others — up to 3 can be active simultaneously for random rotation, unlike a typical "single active" toggle) |
| `DELETE` | `/api/sports-masterclass-qr/:id` | Remove a QR (frees a slot for a new one) |
| `GET` | `/api/sports-masterclass-settings` | Current registration window + fees + emergency status |
| `PUT` | `/api/sports-masterclass-settings` | Update `opens_at` / `closes_at` / `regular_fee` / `emergency_fee` |
| `PATCH` | `/api/sports-masterclass-settings/emergency` | Body `{ active: boolean, note?: string }` — flips `emergency_override_active` immediately, stamps `emergency_activated_by_*` / `emergency_activated_at` when turning on |

Response envelope must match existing controllers: `{ data, total, page, pages }` for
paginated lists, `{ success, ...}` for mutations, matching `sportsAttendanceController.js`
conventions exactly (see `getOverrideLogs`, `overrideAttendance` for the pattern to copy).

**QR upload note:** store the cropped image file on disk under
`server/public/masterclass-qr/` (Phase 4 does the client-side cropping UI; you just need to
accept whatever image buffer arrives via multer and write it to disk, returning the public
path as `image_path`). No server-side cropping logic needed in this phase.

### 5.4 Boost engine requirements recap
- Transaction per registration (or batched per event) — never partial writes.
- Idempotent: safe to re-run; `upsert` keyed on `registration_id` (unique constraint already
  exists per Phase 1's §5.3 schema).
- Must call/await `waitForRebuildComplete()` from the existing
  `generateSportsAttendance.js` export before computing, so it never reads a half-rebuilt
  base percentage.
- Log with the existing `logger` utility (`server/utils/logger`), same structured-log style
  (`logger.info({ stuNum }, 'message')`) as `generateSportsAttendance.js`.
- See §3.3 in the shared context for the exact matching algorithm (punch date + time window).

### 5.5 Definition of done for Phase 2
- All 5 models load without Sequelize sync errors against the Phase-1-created tables.
- Postman collection (or equivalent) demonstrating: create event (confirm `event_uid` comes
  back auto-filled and non-duplicating across repeated creates) → insert a test registration
  row via the API → run the boost engine manually → `sports_masterclass_attendance_boost`
  row appears correctly for a punch you seed in `sportsatt_devicelog1part1`.
- QR upload correctly rejects a 4th QR with a friendly `400`, not a raw trigger exception.
- Registration insert correctly rejects a duplicate UTR (whether the same student retries
  or a different student happens to submit the same 12 digits) with a friendly `409`/`400`,
  not a raw Postgres unique-violation.
- `GET /api/sports-masterclass-settings` and the `PATCH .../emergency` toggle both work and
  correctly reflect in `app.fn_masterclass_registration_is_open()` when queried directly.
- No frontend, no Rust — Engineer A's phase ends at working APIs + working cron.
