# PHASE 4 — Integration
## Sports MasterClass Event — Attendance Boost Program

**Assigned to:** Jofrey (Integrator)
**Depends on:** Phase 1 (schema), Phase 2 (working admin APIs + boost engine), and Phase 3
(working public registration portal) all complete.
**Delivers:** The finished, wired-together feature — admin UI, dashboard badges, exports.

> This file is self-contained: shared context (§0–4) first, then your specific scope (§5).
> Skim §5 of `PHASE2_Backend_Core.md` and `PHASE3_Rust_Public_Portal.md` too before you
> start, since you're consuming both of their outputs directly.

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
## 5. Phase 4 — Integration (You)

**Goal:** wire Phases 2 and 3 into the existing admin experience so coaches/admins can set
up events, manage QR codes, control the registration window (including the emergency
override), see registrations, and — most importantly — **see the boost reflected everywhere
attendance is already shown or exported.**

**Assumption you can rely on:** Phase 1's tables/triggers/functions and Phase 2's admin APIs
both already exist and work; Phase 3's public portal is live at `/MasterClassRegistration`
and is already producing real rows in `sports_masterclass_registrations`. Your job is the
admin-facing surface and the wiring into existing pages/exports — you write no new schema
and no Rust.

### 5.1 New Admin screens

```
src/pages/
├── SportsMasterClassEventSetup.jsx          # create/edit/close events, term dropdown
├── SportsMasterClassDashboard.jsx           # per-event registration counts by batch, search/list registrations
├── SportsMasterClassQrManager.jsx           # upload + crop + activate/deactivate QR codes (max 3, shows rotation status)
└── SportsMasterClassRegistrationSettings.jsx # registration window open/close date-time, emergency override switch, fee display
```

Add to `src/constants/navigation.js`, inside the existing **"Sports Admin"** group
(children array, same `roles` array already used for the other Sports entries):
```js
{ name: 'MasterClass Events', href: '/sports-masterclass-events', icon: TrophyIcon, roles: ['admin', 'SportsFaculty', 'SportsVisitingFaculty'] },
{ name: 'MasterClass Dashboard', href: '/sports-masterclass-dashboard', icon: HomeIcon, roles: ['admin', 'SportsFaculty', 'SportsVisitingFaculty'] },
{ name: 'MasterClass QR Codes', href: '/sports-masterclass-qr', icon: ClipboardDocumentListIcon, roles: ['admin'] },
{ name: 'MasterClass Registration Settings', href: '/sports-masterclass-settings', icon: ClipboardDocumentListIcon, roles: ['admin'] },
```
Add matching protected `<Route>` entries in `src/App.jsx`, inside the existing
`ProtectedRoute` block next to `/sports-dashboard` etc.

### 5.2 Registration Settings screen (new — implements §3.6 of the shared context)

`SportsMasterClassRegistrationSettings.jsx` calls Phase 2's
`GET/PUT /api/sports-masterclass-settings` and `PATCH .../emergency`:

- Two date-time pickers: **Opens At** / **Closes At** (use the same date-time input
  component already used elsewhere in the admin UI for consistency — check
  `SportsCourseSetup`/event-date pickers in the existing Sports Registered Students /
  Schedule admin screens for the exact component already in use, and reuse it rather than
  introducing a new date-time picker library).
- A read-only display of the **current fee** (₹200 or ₹300) so the admin can confirm what
  students are currently being told to pay.
- A single, visually distinct **Emergency Override** switch (large, red/orange when active,
  clearly labeled "Emergency: Registration form is OPEN regardless of the window above").
  Flipping it calls `PATCH .../emergency` immediately — a lightweight confirm dialog is
  fine ("Turn on emergency access? Students will be able to register immediately,
  regardless of the configured window.") but this must not be buried behind multiple steps;
  it's meant to be fast in a genuine emergency.
- Show `emergency_activated_by_username` / `emergency_activated_at` underneath the switch
  when active, so it's clear who turned it on and when — this is already tracked by Phase
  2's API, just surface it.

### 5.3 QR Manager screen (updated — max 3, randomized, no single-active concept)

`SportsMasterClassQrManager.jsx`:
- List view shows **up to 3** QR code cards (not a single "the active one" — all active ones
  rotate randomly per §3.7). Each card shows the QR image thumbnail, `label`,
  `account_holder_name`, `upi_vpa`, and an Active/Inactive toggle (`PATCH .../:id/toggle-active`)
  — toggling does **not** affect the other cards, since more than one can be active at once.
- "Upload New QR" button is disabled with a tooltip ("Maximum of 3 QR codes — delete one to
  add another") once 3 rows exist, matching the friendly `400` Phase 2's API already
  returns; don't rely solely on the disabled button — still handle the API error gracefully
  in case of a race (two admins uploading simultaneously).
- **Cropping:** add `react-easy-crop` (lightweight, MIT-licensed, no existing cropper is in
  the codebase today) as a new dependency. Flow: admin selects image → modal opens with a
  square (1:1) crop for QR legibility → "Save" posts the cropped `Blob`/`File` to
  `POST /api/sports-masterclass-qr` (multipart) along with `label`, `account_holder_name`,
  and `upi_vpa` fields.
- Visually note near the top of the screen: *"These QR codes are shown to students in random
  rotation to spread payment volume across accounts — there is no single 'active' QR."*

### 5.4 Wiring the boost into `SportsAttendanceDashboard.jsx`

This is the core integration work:

1. **Data fetch:** extend `sportsAttendanceController.getStudentDetails` /
   `getStudentCalendar` (in `server/controllers/sportsAttendanceController.js`) to also
   query `app.sports_masterclass_attendance_boost WHERE stu_num = X AND attended = true`,
   grouped by `boosted_sport_course`, and include this in the JSON response as a new
   `masterclass_boosts` array per group, alongside the existing `dates` object already
   built by `groupForCalendar()`.
2. **Calendar badge:** in `groupForCalendar()`, for each date that matches an
   `event_date` in a matched boost row, inject a calendar entry with a new color —
   **dark green `#145A32`** (distinct from the existing biometric-present `#2ECC71`) and
   `attendance: 'MC'` (new status code, alongside the existing `'P' | 'A' | 'F'`).
3. **Legend:** add one more `<Badge>` to the legend block (around line 362-367 in
   `SportsAttendanceDashboard.jsx`) — `<Badge bg="#145A32" color="white">MasterClass Boost (+10%)</Badge>`.
4. **Percentage breakdown:** wherever the summary percentage is rendered (the
   `buildSummary()` output consumed by the dashboard table/modal), add a breakdown line:
   *"64% (54% attendance + 10% MasterClass)"* — compute exactly as in §3.4 of the shared
   context. If a student has 2 boosts on the same course, show *"74% (54% attendance + 20%
   MasterClass — 2 events)"*.
5. **Filters:** add a "MasterClass Boosted" filter chip/column option to the dashboard table
   so coaches can quickly see who used the program.

### 5.5 Excel exports — new `MasterClassAttendance` tab

Modify both `exportSportsAttendance` and `exportConsolidatedSportsAttendance` in
`server/controllers/sportsAttendanceController.js`:
- Keep the existing main worksheet exactly as-is, but **add the boost total into the main
  tab's percentage column** and add one new column: `Attendance Breakdown` (e.g.
  `"54% base + 10% MC"`).
- Add a second worksheet via `workbook.addWorksheet('MasterClassAttendance')` (same
  `ExcelJS` instance, same header-bold + `FFD9EAD3` fill style already used in the existing
  export) listing: `Student Number, Student Name, Boosted Sport Course, Event Name, Event Date, Attended (Y/N), Boost %, QR Account Used, UTR`.
  Source this from a new query joining `sports_masterclass_attendance_boost` →
  `sports_masterclass_events` (for `event_name`) → `sports_masterclass_registrations` (for
  `qr_account_name` and `transaction_id`), filtered by whatever filters the export already
  accepts (`stu_num`/`term`/`sports_course` etc. — reuse the existing `conditions[]` pattern
  from `exportConsolidatedSportsAttendance`, adapted to the new tables).
- **Add a third worksheet: `MasterClassPaymentReconciliation`** — a per-QR-account summary
  (`Account Holder Name, UPI VPA, Number of Registrations, Total Expected (count × fee)`),
  grouped from `sports_masterclass_registrations.qr_account_name` — this directly answers
  "how much came into Account X vs Y vs Z" from §3.7 of the shared context, which finance
  will need every term.

### 5.6 Reconciling the two cron engines

Confirm in `server.js`/wherever crons are started that `startMasterClassBoostCronJob()`
(Phase 2) is started **after** `startCronJob()` (existing `generateSportsAttendance`), and
that the boost job truly waits on `waitForRebuildComplete()` every tick — write an
integration test that seeds a punch, runs both jobs back-to-back, and asserts the dashboard
API returns the correctly boosted percentage with no race window.

### 5.7 End-to-end regression checklist
- Admin can create a MasterClass event, upload/crop/activate up to 3 QR codes, set the
  registration window, and flip the emergency override — and see all of this immediately
  reflected on the live `/MasterClassRegistration` page (`/status`, `/active-qr` reflect the
  changes without a Rust service restart).
- A student who registers via Phase 3's public form for **two different events in one
  visit** and punches in during both event windows shows **two separate dark-green
  MasterClass badges** on `SportsAttendanceDashboard.jsx`, with the breakdown percentage
  correctly summing both boosts.
- Both Excel exports include the new `MasterClassAttendance` and
  `MasterClassPaymentReconciliation` tabs, and the breakdown column on the main tab.
- Full regression pass on the *existing* Sports Attendance Dashboard, Override Logs,
  Registered Students, and Unique Schedule pages to confirm nothing regressed.
- Test the emergency override end-to-end: set the window to a closed state, confirm the
  public form shows the closed screen, flip emergency on from
  `SportsMasterClassRegistrationSettings.jsx`, confirm the form becomes reachable within
  the same cron/cache latency the rest of the module already tolerates (i.e. near-instant,
  since `/status` reads the settings row live on every call — no caching layer should sit in
  front of it given how time-sensitive an emergency toggle is).
