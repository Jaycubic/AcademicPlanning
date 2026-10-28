# PHASE 06 — Tagged Elective Catalog and Admin Configuration

**Goal:** use the existing AcademicPlanning tagged-elective workflow as the default choice source, while giving authorized admins versioned control over campaigns and rules. Do not create a second independent curriculum/tagging system.

## 1. Core domain objects

Implement these concepts in Rust, with persisted records in the shared PostgreSQL database:

- **Campaign**: a specific elective-selection window associated with an existing planning cycle, academic year, semester/term, batch/cohort scope and eligible population.
- **Campaign version**: an immutable revision of source snapshot and policy used after publication. Draft revisions may be edited; published revisions require a controlled new version or explicit pause-and-republish operation.
- **Candidate snapshot**: the eligible course/options set resolved from planning allocations and applicable course decisions for a campaign. Record source identifiers/version/digest and generation timestamp; never copy full student profiles into the snapshot unnecessarily.
- **Selection policy**: validated configuration for credit/course limits, category/tag groups, deadlines, allowed edits and selection mode.
- **Selection submission**: the student's complete committed choice set for the campaign.
- **Review/audit event**: an append-only record of admin and student actions.

Use existing plan tables as authoritative input, not as the portal's mutable state store. A portal selection must not update an academic allocation, official registration, transcript or seat count unless an explicitly approved integration contract says so.

## 2. Default candidate-source contract

The initial implementation must query the selected usable planning cycle and only include rows that satisfy the candidate truth table approved in Phase 1:

1. Same `cycle_id` as the campaign.
2. Same applicable batch/program/student and semester scope.
3. `alloc_class = 'ELECTIVE'` for selectable elective candidates. Do not display `CORE` rows as electives by default.
4. Student-specific eligibility comes from their own `plan_allocation` records or the verified equivalent query—not from a general course list alone.
5. Allocation statuses `REMOVED` and `BLOCKED_NEGATIVE` are never selectable. `SELECTED` must be interpreted according to the existing workflow and current portal state; do not confuse an existing planning allocation with a student's portal submission.
6. Resolve `app.plan_course_decision` by the full scoped key: `(cycle_id, batch, semester_norm, course_code)`.
7. If the decision is `DROPPED`, hide the candidate for every affected student in that exact scope, regardless of tag or previous snapshot.
8. Missing decision rows may default to `ACTIVE` only if that is the verified existing schema contract. Record the default in provenance.
9. `FROZEN` must not be exposed as a new selectable option until the planning owner documents its intended meaning and tests it.
10. Validate the plan cycle's usable lifecycle state. Do not serve a DRAFT or incomplete plan just because rows exist.

Because course decision status can change after a candidate snapshot is created, the snapshot is for audit/display performance only. On every final submit transaction, re-read the current decision and eligibility. A dropped course must fail validation even if an old page still shows it.

## 3. Admin campaign lifecycle

Use an explicit state machine; do not use booleans that can produce contradictory states.

```text
DRAFT -> CONFIGURED -> PREVIEWED -> PUBLISHED -> OPEN -> CLOSED -> FINALIZED -> ARCHIVED
                       |              |           |
                       +-- revise ----+-- pause --+
```

Suggested operations:

- Create draft campaign against an existing plan cycle.
- Select a semester/term and target cohort scope.
- Preview candidates and exclusions, including dropped/removed/blocked counts.
- Configure policy and resolve validation errors.
- Publish a version with actor, timestamp, policy version and source digest.
- Open/close the selection window at configured server-side timestamps.
- Pause an open campaign only with an audit reason.
- Reopen only under a documented policy; do not silently extend deadlines.
- Finalize once verified submissions/results are ready.

Each transition must be authorized, transactional and audited. Repeated transition requests should be idempotent or return a clear conflict response. The server clock is authoritative; clients cannot choose their own deadline semantics.

## 4. Required admin policy fields

Implement schema-backed, validated configuration for:

- Academic year / planning cycle.
- Target semester/term and batch/program/cohort scope.
- Eligible student population and relevant major/minor/program tags.
- Selection mode: `PREFERENCE_COLLECTION` or `SEAT_CAPPED_SELECTION`.
- Minimum target semester credits, default 18 only if the admin explicitly confirms that policy for this campaign.
- Handbook-based hard minimum/maximum credit load applicable to the student's cohort; show the policy source/version.
- Minimum/maximum course count and/or credit count per option group (Major, Minor, Open, or configured tags) where needed.
- Whether fixed/core credits count toward the minimum target.
- Whether the student chooses a complete selection or ordered preferences.
- Whether choices may be edited after submission and the deadline for changes.
- Whether advisor approval is required before finalization.
- Optional capacity, waitlist and tie-breaker rules only for seat-capped mode.
- Help text, policy version, publish window, and admin owner.

Do not hardcode “four Major courses and two Minor courses” as a universal rule. It may be an initial campaign configuration if supported by the planning team. Store integer counts and numeric credits as typed columns; never parse policy math out of UI copy.

## 5. Admin APIs (Rust-owned)

The Node proxy contract is specified in Phase 9. Implement Rust handlers for:

```text
POST   /internal/v1/admin/campaigns
GET    /internal/v1/admin/campaigns
GET    /internal/v1/admin/campaigns/{campaign_id}
PATCH  /internal/v1/admin/campaigns/{campaign_id}/draft
POST   /internal/v1/admin/campaigns/{campaign_id}/preview
POST   /internal/v1/admin/campaigns/{campaign_id}/publish
POST   /internal/v1/admin/campaigns/{campaign_id}/open
POST   /internal/v1/admin/campaigns/{campaign_id}/pause
POST   /internal/v1/admin/campaigns/{campaign_id}/close
POST   /internal/v1/admin/campaigns/{campaign_id}/finalize
GET    /internal/v1/admin/campaigns/{campaign_id}/coverage
GET    /internal/v1/admin/campaigns/{campaign_id}/audit
```

Route names are proposed contracts; lock them with the frontend/Node team before implementation. Every mutating route requires an authenticated staff actor assertion from Node that Rust validates; never trust `actor_id`, role, or email supplied in JSON.

## 6. Candidate preview and diagnostics

Preview must report aggregate counts and reasons, not dump personally identifiable student data:

- students in scope / ineligible / no verified email;
- active tagged options;
- dropped, removed, blocked and frozen rows by reason;
- invalid or unparseable course credits;
- duplicate scoped course keys;
- missing plan cycle/policy/source data;
- option-group counts and credit feasibility range;
- number of students with no feasible option set.

Do not silently coerce `credits` from text to zero. Parse and validate using a strict decimal parser. Invalid credit rows are excluded from submission options and surfaced to admins for correction.

## 7. Tests and acceptance gate

- [ ] Candidate truth-table tests cover every allocation status and each course decision.
- [ ] Course `DROPPED` is excluded for every affected student in the matching scope.
- [ ] Same course code in another batch/semester/cycle remains unaffected.
- [ ] `FROZEN` behavior is blocked until policy is defined.
- [ ] Campaign version is immutable after publication except via audited revision.
- [ ] Candidate preview is reproducible from its source digest.
- [ ] Admin cannot publish an invalid or infeasible policy.
- [ ] A student cannot use admin routes and a staff role cannot be forged in request JSON.
- [ ] No campaign is open before an explicit authorized `open` transition.
