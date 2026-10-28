# PHASE 02 — Handbook Rules, Product Contract and Domain Decisions

**Goal:** turn the supplied handbook and the current tagged-elective workflow into explicit, versioned requirements. The detailed 76-page review is in `HANDBOOK_76_PAGE_REVIEW.md`.

## 1. Handbook scope and caution

The supplied PDF is *Undergraduate Academic Handbook 2024–25, Class of 2025–26*. It is 76 PDF pages including cover/front matter and 25 numbered sections. It must not be treated as a current universal rulebook for every student cohort, postgraduate program or future academic year without confirmation.

For UG course registration, Sections 10 and 14 are directly relevant:

- Section 10 lists typical and maximum loads that vary by year and odd/even semester. It says a full-time student must register for a minimum of **12 credits per semester**. Exceeding the maximum permissible limit requires Dean permission; additional fees may apply.
- Section 14 says the student must be eligible, there must be a vacancy, the schedule must not conflict, applicable financial obligations must be cleared, and the maximum course load must not be exceeded. Prerequisites apply. A degree audit follows registration; ineligible courses may be unregistered.
- Section 14.3 defines time-limited add rules; Section 14.4 defines drop/withdrawal behavior. The portal must not make claims about official grade/transcript consequences unless the university explicitly makes this portal part of official registration.
- Section 22 says first-year students must consult and obtain faculty-advisor approval for course choices before registration; advisor approval is also required for registration and add/drop according to this handbook.
- Sections 4.10–4.13 define Major/Minor/Double Major constraints and credit requirements. A 3-year Minor is optional; a 4-year Minor is mandatory; Double Major is limited to 4-year programs and has distinct eligibility requirements.

**Important:** the user's proposed 18-credit final load is a possible campaign policy, not the universal minimum stated by this handbook. Do not hardcode 18 as a handbook rule. Allow the authorized admin to configure `minimum_target_credits` per applicable cohort/program/semester. Keep the handbook minimum (12 for the relevant Class 2025–26 UG policy) and cohort/year-specific maximums as separately versioned policy fields.

## 2. Elective option terminology

Implement these distinct concepts:

- **Candidate option:** a currently active course option present in the canonical tagged-elective source for this planning cycle and eligible for this student.
- **Selected course:** a draft choice saved by this student; not necessarily final/approved.
- **Submitted selection:** the student's complete requested selection set in a single atomic operation.
- **Approved/confirmed selection:** accepted under any configured advisor/admin approval step.
- **Dropped course:** a course decision that makes the course unavailable in its applicable planning scope. It is hidden from all affected students, not merely from a single student's interface.
- **Removed allocation:** a student-specific candidate row that is no longer eligible. It is not offered.
- **Flexible semester metadata:** if source course metadata is expressed as an either/or pool, never display it as two simultaneous offerings. Student-facing options must be tied to the published campaign semester.

Do not conflate “student selected an option” with “official course registration completed” until the owner confirms those are the same business event. Campaigns must declare one mode:

1. `PREFERENCE_COLLECTION`: collects choices for planners; it does not guarantee a seat.
2. `SEAT_CAPPED_SELECTION`: reserves capacity atomically and refuses oversubscription.

Do not silently infer seat allocation from a course's existence in the plan.

## 3. Candidate source and course-drop contract

Default catalog: the current plan's tagged elective allocation data, not a manually copied Excel catalog and not an independently reimplemented frontend tag rule.

For a student and campaign, choices are the intersection of:

1. the student's eligible rows in the current authorized `plan_cycle`;
2. rows marked as elective by the canonical tagged-elective workflow;
3. the campaign's academic year / semester / batch / program scope;
4. an active and published course-level decision;
5. prerequisites and any other eligibility conditions that are available from an authoritative source;
6. the campaign's configured elective groups and policy.

`DROPPED` at the relevant course decision scope suppresses the option for **all affected students**. The same check runs when rendering options and immediately before saving/submitting. Existing submitted selections for a newly dropped course are flagged as invalidated and require a replacement or an authorized resolution. Do not leave stale choices selectable because a browser has cached the list.

Use the planning workflow's scoped decision key (cycle/batch/semester/course) unless the owner defines a global course-code drop. If the same course code is active in another batch/semester, do not accidentally hide it there. The admin UI should make the scope of a drop visible.

## 4. Rules the service must validate

Server-side validation is authoritative. The UI may preview but never make the final decision.

- Student is active/eligible for the campaign and its cohort/batch.
- Campaign is published/open and within the configured registration window in `Asia/Kolkata` display time; store timestamps in UTC.
- Each selected course exists in the current eligible candidate set and is not dropped/removed/blocked.
- No duplicate course selection within a student's campaign/semester, unless the academic owner provides a documented exception.
- Configured group requirements are met (e.g. Major elective group, Minor elective group, Open elective group) without hardcoding `4 Major + 2 Minor` for all students.
- The resulting projected total is calculated from authoritative fixed/core plan credits plus the selected elective credits, deduplicating a course where required. Credit values must be parsed/validated; malformed credit rows cannot crash the whole portal.
- Minimum target credits, maximum load and any extra-credit approval are evaluated against versioned policy.
- Prerequisites, schedule conflicts, seat capacity and financial holds are enforced only when authoritative inputs are mapped and approved. If source data is not available, do not falsely display “eligible” or “no conflict”; make the unresolved state explicit and block final confirmation if policy requires it.
- First-year advisor approval should be represented as a workflow state when required by the applicable handbook/policy. Do not fake approval from the frontend.
- A final submitted selection is immutable unless the campaign is open for revisions or an authorized admin reopens it, with audit history.

## 5. Admin-configurable policy schema

An admin must be able to configure each campaign/scope, including:

- academic year, semester, planning cycle, batches/programs;
- open/close window and timezone display;
- allowed elective tags/categories;
- required/minimum/maximum picks by group;
- target minimum credits and applicable maximum load;
- whether to include fixed/core credits in the calculation and which exact status rows count;
- course prerequisites, schedule conflict and financial-hold enforcement mode (`BLOCK`, `WARN`, `DEFER`) when supported;
- advisor approval required or not, determined per cohort/policy;
- selection mode (`PREFERENCE_COLLECTION` or `SEAT_CAPPED_SELECTION`);
- revision rules, waitlist policy if used, and late exception process;
- source planning-cycle and candidate snapshot version;
- an effective policy version and a human-readable reason for changes.

Policy changes after students have submitted must never silently reinterpret old submissions. Create a new version; calculate affected selections; require an explicit migration/reselection decision and audit it.

## 6. Unresolved business answers are implementation gates

Do not guess these; record the answer in the source map before enabling a real campaign:

- Is this portal collecting preferences or executing seat-limited registration?
- What is the currently approved student credit minimum/target for each active cohort? Does the 18-credit target apply to all, or only some cohorts?
- What are the exact choice counts by elective group, degree/program and semester?
- Which statuses in `plan_allocation` count as eligible choices, and how are forced options represented?
- Does `FROZEN` mean unavailable to new selections, merely protected from edit, or something else?
- Is advisor approval required before submission, or does submission create an approval-pending record?
- Where are authoritative prerequisites, timetable conflicts, course capacities/vacancies, financial holds and current student eligibility stored?
- Which handbook/policy version applies to each target cohort?

## Acceptance gate

- [ ] The handbook policy map is reviewed by the academic owner.
- [ ] The campaign policy template is explicit, versioned and testable.
- [ ] The admin must choose preference-collection vs seat-capped semantics.
- [ ] The user-defined 18-credit goal, if used, is a versioned config value and not called a handbook universal.
- [ ] All undefined academic inputs have an explicit `BLOCK`, `WARN`, or `DEFER` policy.
