# PHASE 1 — Database (Full SQL — you run this directly)
## Sports MasterClass Event — Attendance Boost Program

**Owner:** Jofrey — this is not handed to an engineer, you run it yourself against the DB.
**Depends on:** Nothing.
**Delivers to:** Phases 2, 3 and 4 all assume every table/trigger/function in this file
already exists in the database. No other phase creates or alters schema.

> This file is self-contained: shared context (§0–4) first, then the complete schema (§5).
> §5 is the entire deliverable — run it top to bottom (respecting the run order in §5.6),
> confirm §5.7's definition of done, and you're finished with this phase.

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
## 5. Phase 1 — Database (full SQL, run this yourself)

**Goal:** every table, trigger, sequence, and function this feature needs, in one idempotent
script. Nothing else. No Node, no Rust, no frontend — just the schema. Every later phase
assumes this has already been run.

All tables are in the **`app`** schema, following the exact style of the `sports_attendance`
table already in production (identity PK, matching COLLATE, fillfactor/dedup indexes,
`OWNER TO jofrey`). Replace `jofrey` with your actual DB owner role if different.

### 5.1 `app.sports_masterclass_events`
*(MasterClassSportsEvent — no `max_capacity` column: confirmed no capacity limit at all.)*

Event IDs are generated **entirely by the database** via a dedicated sequence + trigger, so
duplication is structurally impossible — no application code ever computes or races to
produce `event_uid`.

```sql
-- ============================================================
-- Sequence + trigger: collision-proof event_uid generation
-- Format: MCE-T<term>-<5-digit global sequence>  e.g. MCE-T2-00001
-- ============================================================
CREATE SEQUENCE IF NOT EXISTS app.sports_masterclass_event_uid_seq
    START 1
    INCREMENT 1
    MINVALUE 1
    NO MAXVALUE
    CACHE 1;

CREATE TABLE IF NOT EXISTS app.sports_masterclass_events
(
    id integer NOT NULL GENERATED BY DEFAULT AS IDENTITY ( INCREMENT 1 START 1 MINVALUE 1 MAXVALUE 2147483647 CACHE 1 ),
    event_uid character varying(20) COLLATE pg_catalog."default",
    event_name character varying(150) COLLATE pg_catalog."default" NOT NULL,
    term numeric NOT NULL,
    event_date date NOT NULL,
    start_time time without time zone NOT NULL,
    end_time time without time zone NOT NULL,
    venue character varying(150) COLLATE pg_catalog."default",
    boost_percentage numeric(5,2) NOT NULL DEFAULT 10.00,
    status character varying(20) COLLATE pg_catalog."default" NOT NULL DEFAULT 'ACTIVE',
    notes text COLLATE pg_catalog."default",
    created_by_user_id integer NOT NULL,
    created_by_username character varying(100) COLLATE pg_catalog."default" NOT NULL,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT sports_masterclass_events_pkey PRIMARY KEY (id),
    CONSTRAINT uq_masterclass_event_uid UNIQUE (event_uid),
    CONSTRAINT chk_masterclass_event_status CHECK (status IN ('ACTIVE', 'CLOSED', 'CANCELLED')),
    CONSTRAINT chk_masterclass_event_times CHECK (end_time > start_time)
)
TABLESPACE pg_default;

ALTER TABLE IF EXISTS app.sports_masterclass_events OWNER to jofrey;

-- Trigger: auto-fill event_uid before insert, using the sequence above.
-- Guaranteed unique because sequence.nextval() is atomic in Postgres —
-- no two concurrent inserts can ever receive the same number.
CREATE OR REPLACE FUNCTION app.fn_generate_masterclass_event_uid()
RETURNS trigger AS $$
BEGIN
    IF NEW.event_uid IS NULL OR NEW.event_uid = '' THEN
        NEW.event_uid := 'MCE-T' || NEW.term::int || '-' ||
            LPAD(nextval('app.sports_masterclass_event_uid_seq')::text, 5, '0');
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_masterclass_event_uid ON app.sports_masterclass_events;
CREATE TRIGGER trg_masterclass_event_uid
    BEFORE INSERT ON app.sports_masterclass_events
    FOR EACH ROW EXECUTE FUNCTION app.fn_generate_masterclass_event_uid();

CREATE INDEX IF NOT EXISTS ix_masterclass_events_term
    ON app.sports_masterclass_events USING btree (term ASC NULLS LAST)
    WITH (fillfactor=100, deduplicate_items=True) TABLESPACE pg_default;

CREATE INDEX IF NOT EXISTS ix_masterclass_events_date
    ON app.sports_masterclass_events USING btree (event_date ASC NULLS LAST)
    WITH (fillfactor=100, deduplicate_items=True) TABLESPACE pg_default;

CREATE INDEX IF NOT EXISTS ix_masterclass_events_status
    ON app.sports_masterclass_events USING btree (status COLLATE pg_catalog."default" ASC NULLS LAST)
    WITH (fillfactor=100, deduplicate_items=True) TABLESPACE pg_default;
```

> Note for whoever writes the INSERT in Phase 2: leave `event_uid` **out** of the insert
> column list entirely (or pass `NULL`) — the trigger fills it in, then read it back via
> `RETURNING event_uid`.

### 5.2 `app.sports_masterclass_registrations`
*(SportsMasterClassStudentsDetails)*

One row = one student's registration **to one event**. Snapshot columns
(`sport_course_1/2/3`) capture *all* the courses the student was enrolled in at the moment
of registering (coach/audit visibility). `boosted_sport_course` is the single authoritative
course this event-registration improves. `transaction_id` stores the **UTR** (§3.5) and is
globally unique. `qr_code_id` / `qr_account_name` record which of the up-to-3 rotating QR
codes was actually used, for payment reconciliation (§3.7). `is_emergency_registration` and
`fee_charged` snapshot which registration-window mode was active at submission time, since
the fee/window settings can change term to term.

```sql
-- Table: app.sports_masterclass_registrations

CREATE TABLE IF NOT EXISTS app.sports_masterclass_registrations
(
    id integer NOT NULL GENERATED BY DEFAULT AS IDENTITY ( INCREMENT 1 START 1 MINVALUE 1 MAXVALUE 2147483647 CACHE 1 ),
    event_uid character varying(20) COLLATE pg_catalog."default" NOT NULL,
    stu_num character(10) COLLATE pg_catalog."default" NOT NULL,
    student_name character varying(80) COLLATE pg_catalog."default" NOT NULL,
    batch character varying(50) COLLATE pg_catalog."default",
    sport_course_1 character varying(120) COLLATE pg_catalog."default",
    sport_course_2 character varying(120) COLLATE pg_catalog."default",
    sport_course_3 character varying(120) COLLATE pg_catalog."default",
    boosted_sport_course character varying(120) COLLATE pg_catalog."default" NOT NULL,
    pre_registration_attendance_pct numeric(5,2),
    transaction_id character varying(12) COLLATE pg_catalog."default" NOT NULL,
    qr_code_id integer,
    qr_account_name character varying(100) COLLATE pg_catalog."default",
    is_emergency_registration boolean NOT NULL DEFAULT false,
    fee_charged numeric(6,2),
    submitted_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT sports_masterclass_registrations_pkey PRIMARY KEY (id),
    CONSTRAINT fk_masterclass_reg_event FOREIGN KEY (event_uid)
        REFERENCES app.sports_masterclass_events (event_uid) ON DELETE CASCADE,
    CONSTRAINT fk_masterclass_reg_qr FOREIGN KEY (qr_code_id)
        REFERENCES app.sports_masterclass_qr_codes (id) ON DELETE SET NULL,
    CONSTRAINT uq_masterclass_reg_student_event UNIQUE (stu_num, event_uid),
    CONSTRAINT uq_masterclass_reg_transaction_id UNIQUE (transaction_id),
    CONSTRAINT chk_masterclass_reg_utr_format CHECK (transaction_id ~ '^[0-9]{12}$')
)
TABLESPACE pg_default;

ALTER TABLE IF EXISTS app.sports_masterclass_registrations OWNER to jofrey;

CREATE INDEX IF NOT EXISTS ix_masterclass_reg_stu_num
    ON app.sports_masterclass_registrations USING btree (stu_num COLLATE pg_catalog."default" ASC NULLS LAST)
    WITH (fillfactor=100, deduplicate_items=True) TABLESPACE pg_default;

CREATE INDEX IF NOT EXISTS ix_masterclass_reg_event_uid
    ON app.sports_masterclass_registrations USING btree (event_uid COLLATE pg_catalog."default" ASC NULLS LAST)
    WITH (fillfactor=100, deduplicate_items=True) TABLESPACE pg_default;

CREATE INDEX IF NOT EXISTS ix_masterclass_reg_boosted_course
    ON app.sports_masterclass_registrations USING btree (boosted_sport_course COLLATE pg_catalog."default" ASC NULLS LAST)
    WITH (fillfactor=100, deduplicate_items=True) TABLESPACE pg_default;

CREATE INDEX IF NOT EXISTS ix_masterclass_reg_stu_boosted
    ON app.sports_masterclass_registrations USING btree (stu_num COLLATE pg_catalog."default" ASC NULLS LAST, boosted_sport_course COLLATE pg_catalog."default" ASC NULLS LAST)
    WITH (fillfactor=100, deduplicate_items=True) TABLESPACE pg_default;

CREATE INDEX IF NOT EXISTS ix_masterclass_reg_qr_code_id
    ON app.sports_masterclass_registrations USING btree (qr_code_id ASC NULLS LAST)
    WITH (fillfactor=100, deduplicate_items=True) TABLESPACE pg_default;
```

> ⚠️ Table creation order matters: `sports_masterclass_qr_codes` (§5.4) must exist **before**
> this table, because of `fk_masterclass_reg_qr`. Run §5.4 before §5.2, or run the whole
> script as one transaction (Postgres resolves FK order within a single transaction as long
> as the referenced table is created earlier in the same script — keep §5.4 physically above
> §5.2 in your final `.sql` file, or simply run the sections in the order: 5.4 → 5.1 → 5.2 →
> 5.3 → 5.5).

**Why no unique constraint on `(stu_num, boosted_sport_course)`:** by design a student may
legitimately register the *same* course for two *different* events (54% → 64% → 74%), so
this must stay a 1-per-event constraint only (`uq_masterclass_reg_student_event`), not a
1-per-course constraint.

**Why `UNIQUE (transaction_id)`:** confirmed in §3.5 — a UTR is issued once per UPI payment;
since each event-registration requires its own payment, the same UTR can never legitimately
appear twice across the whole table.

### 5.3 `app.sports_masterclass_attendance_boost`
*(The derived/materialized boost ledger. Same architectural role as `sports_attendance`
plays relative to `sportsatt_devicelog1part1`.)*

```sql
-- Table: app.sports_masterclass_attendance_boost

CREATE TABLE IF NOT EXISTS app.sports_masterclass_attendance_boost
(
    id integer NOT NULL GENERATED BY DEFAULT AS IDENTITY ( INCREMENT 1 START 1 MINVALUE 1 MAXVALUE 2147483647 CACHE 1 ),
    registration_id integer NOT NULL,
    event_uid character varying(20) COLLATE pg_catalog."default" NOT NULL,
    stu_num character(10) COLLATE pg_catalog."default" NOT NULL,
    student_name character varying(80) COLLATE pg_catalog."default" NOT NULL,
    boosted_sport_course character varying(120) COLLATE pg_catalog."default" NOT NULL,
    term numeric NOT NULL,
    event_date character varying(10) COLLATE pg_catalog."default" NOT NULL,
    event_name character varying(150) COLLATE pg_catalog."default" NOT NULL,
    matched_punch_time character varying(5) COLLATE pg_catalog."default",
    attended boolean NOT NULL DEFAULT false,
    boost_percentage numeric(5,2) NOT NULL DEFAULT 10.00,
    computed_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT sports_masterclass_attendance_boost_pkey PRIMARY KEY (id),
    CONSTRAINT fk_masterclass_boost_registration FOREIGN KEY (registration_id)
        REFERENCES app.sports_masterclass_registrations (id) ON DELETE CASCADE,
    CONSTRAINT uq_masterclass_boost_registration UNIQUE (registration_id)
)
TABLESPACE pg_default;

ALTER TABLE IF EXISTS app.sports_masterclass_attendance_boost OWNER to jofrey;

CREATE INDEX IF NOT EXISTS ix_masterclass_boost_stu_num
    ON app.sports_masterclass_attendance_boost USING btree (stu_num COLLATE pg_catalog."default" ASC NULLS LAST)
    WITH (fillfactor=100, deduplicate_items=True) TABLESPACE pg_default;

CREATE INDEX IF NOT EXISTS ix_masterclass_boost_stu_course_term
    ON app.sports_masterclass_attendance_boost USING btree (stu_num COLLATE pg_catalog."default" ASC NULLS LAST, boosted_sport_course COLLATE pg_catalog."default" ASC NULLS LAST, term ASC NULLS LAST)
    WITH (fillfactor=100, deduplicate_items=True) TABLESPACE pg_default;

CREATE INDEX IF NOT EXISTS ix_masterclass_boost_attended
    ON app.sports_masterclass_attendance_boost USING btree (attended ASC NULLS LAST)
    WITH (fillfactor=100, deduplicate_items=True) TABLESPACE pg_default;
```

`attended = true` **only** when a biometric punch is found in `sportsatt_devicelog1part1`
for that `stu_num` on `event_date` with `punch_time` between `start_time` and `end_time`
(inclusive). If a student registers but never punches in during the event window, the row
stays `attended = false` and contributes **0%** boost.

### 5.4 `app.sports_masterclass_qr_codes`
*(Configurable, uploadable UPI QR codes — max 3, randomly rotated, fully independent of
sport/coach.)*

```sql
-- Table: app.sports_masterclass_qr_codes

CREATE TABLE IF NOT EXISTS app.sports_masterclass_qr_codes
(
    id integer NOT NULL GENERATED BY DEFAULT AS IDENTITY ( INCREMENT 1 START 1 MINVALUE 1 MAXVALUE 2147483647 CACHE 1 ),
    label character varying(100) COLLATE pg_catalog."default" NOT NULL,
    account_holder_name character varying(100) COLLATE pg_catalog."default" NOT NULL,
    upi_vpa character varying(100) COLLATE pg_catalog."default" NOT NULL,
    image_path character varying(255) COLLATE pg_catalog."default" NOT NULL,
    is_active boolean NOT NULL DEFAULT true,
    uploaded_by_user_id integer NOT NULL,
    uploaded_by_username character varying(100) COLLATE pg_catalog."default" NOT NULL,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT sports_masterclass_qr_codes_pkey PRIMARY KEY (id)
)
TABLESPACE pg_default;

ALTER TABLE IF EXISTS app.sports_masterclass_qr_codes OWNER to jofrey;

CREATE INDEX IF NOT EXISTS ix_masterclass_qr_is_active
    ON app.sports_masterclass_qr_codes USING btree (is_active ASC NULLS LAST)
    WITH (fillfactor=100, deduplicate_items=True) TABLESPACE pg_default;

-- Hard cap: at most 3 QR codes may ever exist in this table at once.
-- Admin must delete/free a slot before adding a 4th. Defense-in-depth —
-- Phase 2's API should also check this before attempting the insert so the
-- error message shown to the admin is friendly rather than a raw DB error.
CREATE OR REPLACE FUNCTION app.fn_enforce_masterclass_qr_max_three()
RETURNS trigger AS $$
BEGIN
    IF (SELECT COUNT(*) FROM app.sports_masterclass_qr_codes) >= 3 THEN
        RAISE EXCEPTION 'Maximum of 3 MasterClass QR codes already exist. Delete one before adding another.';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_masterclass_qr_max_three ON app.sports_masterclass_qr_codes;
CREATE TRIGGER trg_masterclass_qr_max_three
    BEFORE INSERT ON app.sports_masterclass_qr_codes
    FOR EACH ROW EXECUTE FUNCTION app.fn_enforce_masterclass_qr_max_three();
```

`is_active` lets admin temporarily pull a QR out of the random-rotation pool (§3.7) without
deleting it (deleting would null out `qr_code_id` on any historical registrations that used
it, via `ON DELETE SET NULL` in §5.2 — the denormalized `qr_account_name` column preserves
the reconciliation trail even after that).

### 5.5 `app.sports_masterclass_registration_settings`
*(New — singleton config row: registration window + emergency override + fee display.)*

```sql
-- Table: app.sports_masterclass_registration_settings
-- Singleton table — always exactly one row, id = 1, enforced by CHECK + seed insert below.

CREATE TABLE IF NOT EXISTS app.sports_masterclass_registration_settings
(
    id integer NOT NULL DEFAULT 1,
    opens_at timestamp with time zone NOT NULL,
    closes_at timestamp with time zone NOT NULL,
    regular_fee numeric(6,2) NOT NULL DEFAULT 200.00,
    emergency_fee numeric(6,2) NOT NULL DEFAULT 300.00,
    emergency_override_active boolean NOT NULL DEFAULT false,
    emergency_override_note character varying(255) COLLATE pg_catalog."default",
    emergency_activated_by_user_id integer,
    emergency_activated_by_username character varying(100) COLLATE pg_catalog."default",
    emergency_activated_at timestamp with time zone,
    updated_by_user_id integer,
    updated_by_username character varying(100) COLLATE pg_catalog."default",
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT sports_masterclass_registration_settings_pkey PRIMARY KEY (id),
    CONSTRAINT chk_masterclass_settings_single_row CHECK (id = 1),
    CONSTRAINT chk_masterclass_settings_window CHECK (closes_at > opens_at)
)
TABLESPACE pg_default;

ALTER TABLE IF EXISTS app.sports_masterclass_registration_settings OWNER to jofrey;

-- Seed the single row so the app never has to handle "no settings exist yet".
-- Defaults the window to closed-in-the-past; admin sets real dates via Phase 4's UI
-- before students are meant to use the form.
INSERT INTO app.sports_masterclass_registration_settings (id, opens_at, closes_at)
VALUES (1, '2000-01-01 00:00:00+00', '2000-01-02 00:00:00+00')
ON CONFLICT (id) DO NOTHING;

-- Single source of truth for "is the form open right now" — used identically
-- by the Rust portal (Phase 3) and any Node/admin preview (Phase 4), so the
-- two codebases can never disagree.
CREATE OR REPLACE FUNCTION app.fn_masterclass_registration_is_open()
RETURNS boolean AS $$
    SELECT emergency_override_active OR (CURRENT_TIMESTAMP BETWEEN opens_at AND closes_at)
    FROM app.sports_masterclass_registration_settings
    WHERE id = 1;
$$ LANGUAGE sql STABLE;

-- Convenience: which fee applies right now (informational display only — see §3.6).
CREATE OR REPLACE FUNCTION app.fn_masterclass_current_fee()
RETURNS numeric AS $$
    SELECT CASE WHEN emergency_override_active THEN emergency_fee ELSE regular_fee END
    FROM app.sports_masterclass_registration_settings
    WHERE id = 1;
$$ LANGUAGE sql STABLE;
```

### 5.6 Run order (single script, top to bottom)

```
5.4  sports_masterclass_qr_codes           (+ trigger)
5.1  sports_masterclass_events             (+ sequence + trigger)
5.2  sports_masterclass_registrations      (+ FKs to 5.4 and 5.1)
5.3  sports_masterclass_attendance_boost   (+ FK to 5.2)
5.5  sports_masterclass_registration_settings (+ functions + seed row)
```

Save all of the above, in that order, as one file — e.g.
`server/scripts/sql/2026_sports_masterclass_schema.sql` — for your own records, even though
you're running it directly rather than handing it to an engineer.

### 5.7 Definition of done for Phase 1
- Script runs clean, top to bottom, on a fresh copy of the `app` schema (idempotent —
  `IF NOT EXISTS` / `ON CONFLICT DO NOTHING` everywhere, safe to re-run).
- `INSERT INTO app.sports_masterclass_events (event_name, term, event_date, start_time, end_time, created_by_user_id, created_by_username) VALUES (...)` (omitting `event_uid`) produces a row with `event_uid` auto-filled like `MCE-T2-00001`, and a second insert in the same term produces `MCE-T2-00002` — no duplicates possible even under concurrent inserts.
- Attempting a 4th QR code insert raises the friendly exception from §5.4's trigger.
- `SELECT app.fn_masterclass_registration_is_open();` returns `false` right after the seed
  insert (since the seeded window is in the year 2000), and `true` once you manually update
  `opens_at`/`closes_at` to bracket "now", or set `emergency_override_active = true`.
