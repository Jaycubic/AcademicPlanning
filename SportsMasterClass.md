# Sports MasterClass Event — Attendance Boost Program
## Project Overview & File Guide (v2 — all questions resolved)

This project is split into **4 files**. Phase 1 is now a standalone, pure-SQL deliverable
you run yourself; Phases 2–4 are code-and-setup only and assume Phase 1's tables already
exist.

| File | Owner | What it delivers |
|---|---|---|
| **`PHASE1_Database.md`** | You (run it directly) | Every `CREATE TABLE`, trigger, sequence, and function. Nothing else — no Node, no Rust, no frontend. |
| **`PHASE2_Backend_Core.md`** | Engineer A | Sequelize models + admin CRUD APIs (events, registrations, QR codes, registration-window settings) + the boost-calculation cron engine. |
| **`PHASE3_Rust_Public_Portal.md`** | Engineer B | The `rust-masterclass-service` microservice, the Node proxy layer, and the public, mobile-first, no-login student registration form. |
| **`PHASE4_Integration.md`** | You (Integrator) | Admin UI (event setup, QR manager, registration-window/emergency-override settings, registration dashboard) + wiring the boost into the existing attendance dashboard and Excel exports. |

### Build order
1. **You run Phase 1 first**, in full, on the real database. Everything downstream assumes
   it's already there.
2. **Phases 2 and 3 can start in parallel** the moment Phase 1 is applied — both only
   depend on the schema, not on each other.
3. **Phase 4 starts once Phases 2 and 3 are functionally complete** — it's the
   integration/wiring pass and the final regression test of the whole feature plus the
   existing Sports module.

### What changed since v1 (for context if you saw the earlier draft)
- Database creation is no longer bundled into "Phase 1 = DB + backend." It's now its own
  phase, run directly by you, with everything else assuming it's already done.
- **Transaction ID** is now specifically the **12-digit numeric UTR** (confirmed from a
  real UPI receipt), not an app-specific transaction ID — see §3.5 in every phase file.
- **Multiple events per visit** is confirmed supported.
- **No capacity limit anywhere** — the `max_capacity` column has been removed entirely.
- **New: Registration Window + Emergency Override.** The form itself opens/closes on an
  admin-configured schedule (`app.sports_masterclass_registration_settings`, a singleton
  settings table with DB-level helper functions), with an immediate manual override switch
  for emergencies. Students can register for **future** events within an open window.
- **New: Fee messaging** — ₹200 regular / ₹300 emergency, shown to students purely as
  informational UI text (not validated against payment amount).
- **QR codes:** capped at **3**, enforced by a database trigger; fully independent of
  sport/coach; **randomly rotated** per visit (not "one active QR") to spread payment load
  across accounts; each registration now records which account's QR (`qr_account_name`) was
  used, for reconciliation — there's a dedicated `MasterClassPaymentReconciliation` export
  tab in Phase 4 for this.
- **`event_uid` duplication is now structurally impossible** — generation moved from
  application code into a Postgres sequence + trigger.
- **Mobile-first is now an explicit, mandatory design constraint** (§3.8 in every phase
  file) — the portal will be opened almost exclusively on phone browsers.
- The old "Open Assumptions" section has been removed — every item on it is now a resolved
  decision folded into the relevant section (see §2 "Confirmed Answers" in every file for
  the full list with reasoning).

### Shared reference (identical in all 4 files, kept in sync)
- §0 Executive Summary
- §1 What Already Exists (the existing Sports module — do not rebuild any of it)
- §2 Confirmed Answers (replaces the old "Open Assumptions" section)
- §3 Core Business Logic (course-mapping rule, boost formula, UTR validation, registration
  window/emergency override, QR randomization, mobile-first requirements)
- §4 Environment Variables Checklist

If the shared sections ever need to change again, edit all four files together (or tell me
and I'll regenerate them) so they don't drift out of sync.
