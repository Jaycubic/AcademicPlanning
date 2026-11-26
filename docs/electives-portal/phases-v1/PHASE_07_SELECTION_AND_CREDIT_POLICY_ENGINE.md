# PHASE 07 — Student Options, Credit Policy, and Atomic Selection

**Goal:** provide one authoritative Rust implementation for listing choices, validating the complete selection, saving drafts, submitting, editing and retrieving the student's selection. React must not implement policy arithmetic.

## 1. Define what a student submits

Campaign configuration must select one mode:

### `PREFERENCE_COLLECTION`

- Student submits an ordered or unordered list of preferences.
- The submission does **not** reserve a seat or guarantee an offering.
- Any later allocation/seat decision occurs in the existing deterministic workflow or a separate approved process.
- The UI must call these “preferences” where that distinction matters.

### `SEAT_CAPPED_SELECTION`

- A submitted choice may reserve capacity.
- Requires an authoritative capacity source, inventory table, tie-breaker, and atomic reservation logic tested in Phase 10.
- No “first-come-first-served” claim unless the database commit timestamp/rules actually implement it.

Never infer the mode from page labels or a frontend flag. Store it in the immutable campaign version.

## 2. Effective course option query

The student-facing option response should be derived from verified identity + campaign + current plan allocations. For each candidate, return only the fields the student needs:

```json
{
  "courseCode": "COURSE101",
  "title": "Example Course",
  "credits": 3,
  "group": "MINOR",
  "tag": "MINOR_ELECTIVE",
  "term": "Sem-1",
  "eligibility": "ELIGIBLE",
  "selected": false,
  "availability": "AVAILABLE"
}
```

The example is illustrative, not a literal real course or guarantee of the schema. Use stable identifiers in POST payloads, not titles or submitted credits.

Rules:

- All choices must be sourced from the authoritative current planning cycle and the student's own verified eligibility.
- Apply the full course-drop decision scope before returning the list.
- Exclude removed, blocked-negative, inactive, out-of-scope or invalid-credit records.
- Do not trust student_id from the request body. Resolve student identity from the authenticated server session.
- Do not trust credits, tag/group, eligibility, term, course status, program, major or minor from the browser. Re-read them server-side during validation.
- Display source/eligibility warnings if some otherwise relevant choices cannot be offered; do not expose internal SQL/database errors.

## 3. Credit calculation contract

The server calculates expected semester load from authoritative plan allocation and selected candidates, not from numbers supplied by the student.

Conceptual calculation:

```text
base_credits = sum(eligible fixed/core/forced courses that policy says count)
selected_credits = sum(current valid selected options, each course counted once)
total_credits = base_credits + selected_credits
```

The exact set included in `base_credits` must be an explicit policy field. Avoid double-counting a course if it appears in more than one tag/category or if an existing allocation and portal selection reference the same course.

Validate all applicable rules:

- configured minimum target semester credits;
- handbook/policy hard minimum and maximum for the student's cohort/program/year;
- group-specific counts or credits (e.g. Major/Minor/Open), if configured;
- allowed Major/Minor combinations as exposed by an authoritative current source;
- course prerequisites and schedule conflicts only if reliable sources are available;
- duplicate courses and cross-listed courses according to verified course identity rules;
- course-level `DROPPED` / allocation `REMOVED` / `BLOCKED_NEGATIVE` status;
- campaign window and immutable policy revision;
- selected course availability and optional capacity at commit time.

The supplied *Undergraduate Academic Handbook 2024–25, Class of 2025–26* states a full-time minimum of 12 credits per semester and gives different typical and maximum loads by year/semester. Its requirements should be versioned by student cohort. It does **not** establish that 18 is the universal minimum. Configure 18 as a campaign target only after authorized confirmation. Do not infer policy for postgraduate students from this undergraduate handbook.

If a student's current choices cannot reach the configured minimum using available options, report `INFEASIBLE_OPTIONS` with a helpful explanation and admin diagnostic. Do not save a selection that pretends the minimum was met.

## 4. API semantics and state model

Recommended student state:

```text
NOT_STARTED -> DRAFT -> SUBMITTED -> (APPROVED if required) -> FINALIZED
                         |  \
                         |   -> CHANGE_REQUESTED (explicit policy only)
                         -> WITHDRAWN (admin/authorized policy only)
```

Avoid conflating `SUBMITTED` with official course registration. The portal's purpose is to capture choices/preferences unless the academic owner explicitly signs off on a downstream registration integration.

Recommended operations:

```text
GET    /student/campaigns/active
GET    /student/campaigns/{campaign_id}/options
GET    /student/campaigns/{campaign_id}/my-selection
PUT    /student/campaigns/{campaign_id}/draft
POST   /student/campaigns/{campaign_id}/submit
POST   /student/campaigns/{campaign_id}/withdraw   # only if allowed
```

`PUT draft` and `POST submit` carry the whole selection set in one request. Server validates the whole set then commits it in one database transaction. Do not loop over courses in the frontend and submit each separately.

## 5. Idempotency and client retries

- Require `Idempotency-Key` for `POST submit` (UUID v4 or another cryptographically random value).
- Store key scoped to authenticated student + campaign + operation, plus request-body hash and resulting response reference.
- Retry with the same key and same body returns the original result without a second commit.
- Same key with a different body returns `409 IDEMPOTENCY_KEY_REUSED`.
- Double clicks and two tabs must never create duplicate submissions.
- A client timeout after the server commits must be resolved via `GET my-selection` or a retry with the same key; never tell the student to submit a fresh transaction immediately.

## 6. Final transaction algorithm

Within a single database transaction:

1. Lock the student's campaign submission row, or insert it safely with a unique key and then lock it.
2. Check idempotency key/body digest.
3. Re-read campaign state/deadline/policy revision.
4. Re-read all candidate course records and current decision/status rows for the requested course IDs.
5. Recompute credit/group/count validations and eligibility.
6. In seat-capped mode, reserve the complete set atomically and fail the entire transaction if any requested seat is unavailable; do not reserve some courses and fail on the rest unless explicit preference semantics say otherwise.
7. Replace draft items and transition submission state within the transaction.
8. Add audit events and idempotency result record.
9. Commit once; respond only after commit succeeds.

Any validation error rolls back all selection-item and capacity changes. No database transaction may be held open while sending email or performing network I/O.

## 7. Course dropped after selection

If a course becomes `DROPPED` after the student has a draft/submission:

- it must disappear from newly fetched options;
- submit/edit must reject it if the transaction recheck finds it dropped;
- existing submissions must be marked `NEEDS_REVIEW` or produce an explicit affected-submission queue in an auditable transaction;
- do not silently delete a student's historical selection;
- admin must see affected submission count and take the documented resolution action;
- student sees a clear message and can reselect only while policy permits.

Never invalidate unrelated occurrences of the same course code outside the exact planning scope.

## 8. Tests and acceptance gate

- [ ] Whole set validates and commits atomically.
- [ ] Any invalid course causes zero partial writes.
- [ ] Credits are recomputed server-side and cannot be forged by changing JSON.
- [ ] Minimum/maximum/target boundaries, duplicate course and group-count boundaries are tested.
- [ ] Flexible terms and exact semesters follow the configured campaign's term logic.
- [ ] Dropped course is rejected even when a browser page was left open before the drop.
- [ ] Same idempotency key/body returns the same result; altered body conflicts.
- [ ] Student can't fetch or change another student's selection by altering an ID in the URL/body.
- [ ] Draft/submission/finalization are distinct from official course registration.
