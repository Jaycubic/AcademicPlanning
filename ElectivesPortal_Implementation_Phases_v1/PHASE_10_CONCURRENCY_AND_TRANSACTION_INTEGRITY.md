# PHASE 10 — Concurrency, Idempotency, and Transaction Integrity

**Goal:** prove correctness when many students verify, read choices, and submit simultaneously. Application-level mutexes are not enough; correctness must hold across multiple Rust processes and restarts through PostgreSQL constraints and transactions.

## 1. Non-negotiable invariants

1. One authoritative identity/session mapping per verified student session.
2. At most one active submission record per `(campaign_id, student_id)` unless versioned resubmission is explicitly supported.
3. A submission contains a complete validated set, never an accidental partial set.
4. A client retry cannot create duplicate submission/audit/capacity effects.
5. Dropped/removed/ineligible courses cannot enter a newly committed submission.
6. If seat caps are active, reserved seats never exceed capacity.
7. A campaign cannot accept a commit past its close time unless an authorized policy explicitly allows it.
8. A published policy revision used for a submission is stable and recorded.
9. A database rollback leaves neither partial submission items nor partial seat reservations.
10. Service restarts do not invalidate already committed submissions or leave workers permanently claiming mail jobs.

## 2. Database constraints are the last line of defense

Use migrations with:

- `UNIQUE(campaign_id, student_id)` on the current submission identity (or an equivalent explicit version model).
- `UNIQUE(submission_id, course_code)` or a canonical course key if cross-list/term identity requires more than course code.
- unique scoped campaign key if only one campaign per cycle/term/batch is allowed.
- unique idempotency key within student/campaign/operation scope.
- check constraints for valid campaign/submission/OTP/outbox states and non-negative counters/credits/capacities.
- foreign keys to campaign, source cycle and submission items where feasible.
- indexes for all high-volume lookups and cleanup tasks, based on query plans rather than guesswork.

Write concurrency integration tests that actually use PostgreSQL. Mock repositories can test business decisions but cannot prove row locking, uniqueness, transaction isolation or reservation correctness.

## 3. Concurrent submit algorithm

Use one transaction per submit. A robust pattern is:

1. Begin transaction.
2. Ensure the `(campaign_id, student_id)` submission row exists using `INSERT ... ON CONFLICT` without overwriting a committed submission.
3. `SELECT ... FOR UPDATE` the submission row.
4. Check the idempotency record and request digest.
5. Lock/read campaign state and the specific course decisions/candidates needed by this selection in a deterministic sorted order to reduce deadlocks.
6. Recompute eligibility/credits/counts and deadline using the database/server authoritative values.
7. In seat-capped mode, atomically reserve all required seats or roll the complete transaction back.
8. Delete/replace the student's draft items only according to the allowed state transition; insert the new set.
9. Write submission state, version, audit record and idempotency result.
10. Commit; only then return the success receipt.

Do not hold a transaction open while sending email, rendering a large report, or calling external services. Use deterministic lock order across code paths. Keep transactions short and configure a statement timeout / lock timeout appropriate to the measured workload.

## 4. Optional seat-capacity reservation

Do not turn on capacity logic until an authoritative capacity source and selection mode have been confirmed.

For a course with `capacity` and `reserved_count`, use a conditional update within the submit transaction, e.g.:

```sql
UPDATE app.elective_portal_capacity
SET reserved_count = reserved_count + 1
WHERE campaign_id = $1
  AND course_key = $2
  AND reserved_count < capacity
RETURNING reserved_count;
```

If this returns no row, capacity is exhausted. For a whole-set all-or-nothing selection, any capacity failure rolls back all reservations and items. A design using one seat per student/course needs a matching unique reservation table so repeated requests do not consume another seat.

If policy is “preferences only,” never create fake reservations. If policy is “first-come-first-served,” define exactly whether ordering is by database commit time or an accepted request sequence, and test it.

## 5. Outbox concurrency (email and other side effects)

Never send SMTP inside an OTP request transaction. Persist a bounded outbox job and return only after the challenge/outbox state is safely committed.

The worker must atomically claim a batch, for example with one transaction/CTE that locks pending rows and updates those exact rows to `PROCESSING` with `claimed_by`, `claimed_at`, and a lease expiry before returning them. Do not do a `SELECT ... FOR UPDATE SKIP LOCKED`, let its autocommit statement finish, then issue a separate update that assumes the selected rows remain locked. PostgreSQL locks are released at transaction end. Recover expired processing leases and retry with capped exponential backoff.

At-least-once delivery is possible if SMTP succeeds but the worker crashes before recording success. Make verification safe against duplicate email: a second copy of the same code should be harmless. Do not promise exactly-once email delivery.

## 6. Race conditions to test explicitly

- 100 concurrent submit requests for the same student and same idempotency key.
- Two browser tabs for same student with two different selection payloads.
- Same student submits while admin closes campaign.
- Admin drops a course while a student submits it.
- Multiple students request the final seat for a course.
- Duplicate OTP verify requests and OTP resend concurrent with code verification.
- Worker crash after atomic claim, during SMTP, and after SMTP success before marking sent.
- Rust restart while requests are in flight.
- PostgreSQL pool exhaustion and a transaction waiting on a row lock.
- Deadlock/serialization failure; retry only safe transactions under bounded retry policy.

## 7. Contention and boundedness rules

- Set finite DB connection pool max/min and acquire timeout.
- Bound Tokio concurrency for mail and noncritical work; student CRUD should not use an unbounded `spawn_blocking` queue.
- Use request timeouts, max body size and rate limits.
- Paginate admin candidate/audit lists; aggregate counts in SQL instead of loading all students into memory.
- Never load an entire student population and all course allocations into a Rust `Vec` for a single request.
- Run load tests from another machine; do not run k6 on the resource-constrained target server at production intensity.

## 8. Acceptance gate

- [ ] Concurrency tests prove no duplicate submission and no partial selection state.
- [ ] Capacity tests prove `reserved_count <= capacity` at all times if capacity mode is used.
- [ ] Dropping a course races safely against submit.
- [ ] OTP challenge attempts cannot exceed the limit under concurrent verify requests.
- [ ] Outbox jobs are claimed once per lease and recover after worker crash.
- [ ] The service survives graceful shutdown/restart without corrupting data.
- [ ] DB constraints remain authoritative even if application validation is bypassed.
