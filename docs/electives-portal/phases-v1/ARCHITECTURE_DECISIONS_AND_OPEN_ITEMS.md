# Electives Portal — Locked Architecture Decisions and Open Items

This document prevents implementation agents from silently guessing business rules or changing the intended service boundaries.

## Locked architecture decisions

1. **Dedicated Rust domain service.** Rust owns student verification/session state, campaign policy, student options, course-drop filtering, credit validation, selection writes, audit and mail-outbox state. Node/Express is a public proxy, not a second business engine.
2. **Same PostgreSQL database, additive portal schema.** Read planning source records; write portal-owned campaign/submission/auth/outbox/audit tables. Do not mutate `plan_allocation`, official registration or grades as a side effect of a preference submission without a separately approved integration contract.
3. **Tagged-elective system is the default candidate source.** The current planning tags/allocations drive the default options. Admin campaigns may configure scope/policy, but the portal must not create a parallel hand-maintained course catalog by default.
4. **Course-level drop is authoritative.** A `DROPPED` decision in the exact cycle/batch/semester/course scope removes the option for every affected student. Recheck at commit.
5. **Email verifies possession.** A student ID is not authentication. Send one-time code only to the eligible student's registered email from the canonical student data. Generic request response prevents ID enumeration.
6. **No OCR, photos or uploads.** Keep the elective service simple, async, bounded and small-payload; do not copy the OCR queue, MediaPipe or upload paths from existing portals.
7. **Atomic complete-selection API.** Draft/submit the whole set in one transaction, with idempotency and database constraints.
8. **Responsive React web first.** Reuse existing React app and create a mobile-first page/PWA if needed. Do not add React Native just to paper over web bugs; actual iOS Safari and Android Chrome tests are mandatory.
9. **Resource-constrained by default.** Start with conservative workers/pools and benchmark all colocated processes. The host reports 7.7 GiB RAM and approximately 4.1 GiB available at one observed time, but available RAM fluctuates and other services compete.
10. **Staged release.** No real student campaign until academic-policy signoff, auth review, DB concurrency tests, load/soak tests, real-device tests and rollback rehearsal are complete.

## Academic policy source boundary

The supplied handbook is *Undergraduate Academic Handbook 2024–25, Class of 2025–26*. It states a 12-credit minimum for full-time registration and variable typical/maximum loads by cohort year/semester. It also describes prerequisites, vacancy, schedule conflicts, first-come registration, add/drop rules, and advisor approval for first-year course choices. It is not proof of policy for all later cohorts or postgraduate programs.

The requested 18-credit minimum/target must remain a campaign setting until the authorized policy owner confirms scope. The same applies to specific counts such as four Major and two Minor electives.

## Open decisions that block production campaign

| Question | Safe default until answered | Approver |
|---|---|---|
| Is a submitted choice a preference or a seat reservation? | Require campaign to choose `PREFERENCE_COLLECTION` or `SEAT_CAPPED_SELECTION`; never infer | Academic/Planning owner |
| What is the 18-credit rule's exact scope and date? | Configurable target separate from handbook minimum/maximum | Academic policy owner |
| What allocation statuses are student-selectable? | Use an explicit truth table validated against existing domain semantics; never expose REMOVED/BLOCKED_NEGATIVE | Planning data owner |
| What does `FROZEN` mean? | Hide from new choices until documented | Planning data owner |
| Do students select one course or ordered backups? | Single selection list unless campaign explicitly enables ranking/preferences | Campaign owner |
| Is advisor approval required for each cohort? | Policy-controlled pending-approval state, not frontend assertion | Academic policy owner |
| Are timetable conflicts/prerequisites accessible in authoritative tables? | Do not claim checks are enforced unless connected and tested; policy chooses BLOCK/WARN/DEFER | Planning/data owner |
| Are seats capped and what is authoritative capacity? | Do not promise or reserve seats without an authoritative source | Planning owner |
| Can a student revise after submission? | Not allowed after close; edits before close create revision/audit | Campaign owner |
| What student record denotes inactive/withdrawn eligibility? | Use only confirmed authoritative status field | Registrar/data owner |
| What retention applies to student choices/audit? | Retain according to approved institutional policy; define cleanup explicitly | Data protection owner |
| Is this an official course-registration action? | No; treat as choice/preference capture until formally approved | Academic owner |
| Who may create, open, close and override campaigns? | Explicit role matrix enforced in Rust | Product/security owner |
| Is a separate Rust Sports Attendance repository available? | No separate ZIP was supplied; inspect the actual repo before root-cause claims | Service owner |

## Product terminology to use

- **Option**: candidate course the student is currently allowed to choose.
- **Draft**: server-persisted, not yet submitted choice set.
- **Submitted selection**: student submitted their choice set; does not automatically mean enrolled.
- **Preference**: ordered/weighted wish under preference mode; no seat guarantee.
- **Reservation**: transactional seat-capacity change only under seat-capped mode.
- **Official registration**: separate academic event; do not use this word unless integration has been approved.

## Evidence required before production

- Source map and candidate status truth table signed off.
- Credit policy and handbook version mapping signed off.
- Fresh-install/upgrade migration and backup/restore pass.
- OTP/session/CSRF, proxy actor and privacy review pass.
- Concurrent submits and course-drop race tests pass against PostgreSQL.
- Load, burst, soak, resource and device tests pass against staging.
- Campaign can be disabled without touching deterministic planning operations.
- Incident/support, audit access and rollback procedure are documented.
