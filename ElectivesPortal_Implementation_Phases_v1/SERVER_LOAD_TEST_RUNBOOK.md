# Server Load Test Runbook — Electives Portal

**Environment:** staging only, synthetic students, test SMTP sink, load generator on separate host. Do not run uncontrolled stress tests against production or on the memory-constrained application host.

## 1. Preflight

Record in `run-manifest.json`:

- date/time, commit and Rust/Node build IDs;
- OS/kernel, CPU/RAM/swap/container quotas;
- other service processes and baseline resource usage;
- Rust workers, DB pool max, worker concurrency, Node timeout and PostgreSQL limits;
- dataset/campaign row counts and whether seat-capacity mode is enabled;
- test mail sink/provider state;
- expected launch cohort, estimated peak concurrent active students and acceptable queue delay.

Check backup/snapshot of the staging database, confirm no real student email distribution, confirm rate limits are configured and know how to abort the run.

## 2. Synthetic data fixture

Prepare distinct synthetic cohorts for:

- eligible student with complete option set;
- student with no registered email / withdrawn / mismatched student-master row;
- student with an ineligible/blocked option;
- course dropped before campaign open;
- course dropped during an open session;
- invalid/missing credit row;
- policy that is feasible and policy whose option set cannot reach minimum credits;
- optional capacity course with a small known inventory;
- campaigns in DRAFT, OPEN, CLOSED, and FINALIZED states.

Use fake IDs and domains; never seed actual student names, IDs or emails. Avoid using real SMTP to send load-generated OTPs.

## 3. Scenarios

Suggested k6 scenario naming:

- `auth_request_code.js`
- `auth_verify_and_session.js`
- `options_read_mix.js`
- `draft_save.js`
- `submit_idempotent.js`
- `same_student_race.js`
- `seat_capacity_race.js` (only if seat mode enabled)
- `course_drop_submit_race.js`
- `otp_outbox_failure.js`
- `campaign_close_race.js`

Each virtual user should follow a plausible flow, not send OTP repeatedly every iteration. The script must preserve one idempotency key for an ambiguous submit retry.

## 4. Stage plan

1. Smoke: 1–5 VUs for 2 minutes. Verify all assertions.
2. Baseline: 5–10 VUs for 5 minutes.
3. Ramp: 25, 50, 100, 200 VUs in separate steps, 5–10 minutes per step.
4. Burst: twice the anticipated peak burst or the approved staging cap, for 1–3 minutes.
5. Contention: race tests with 50–200 simultaneous attempts at same student, course decision, or last seat.
6. Soak: 60 minutes at the last stable target load.
7. Recovery: stop traffic, restart one service in staging, confirm outbox drains and service recovers.
8. Fault: SMTP off, database pool constrained, introduce controlled DB restart or network fault; only one fault at a time.

The final scale should be based on measured expected concurrent students, not these initial VU values alone. Establish a formal abort threshold before each stage.

## 5. Metrics to collect

- Request rate, p50/p90/p95/p99, HTTP error and timeout rates by route.
- Node proxy upstream latency/error; request body rejects and rate limits.
- Rust process RSS/CPU, restarts, task count, open FDs and socket count.
- PostgreSQL connection active/idle/waiting, slow query count, lock waits, deadlocks, rollbacks and pool acquisition timeouts.
- Email outbox pending count/oldest age/retry/dead-letter count and delivery latency.
- Selection consistency queries and capacity invariants after every submit race.
- Swap-in/out and memory pressure while other colocated services run.

Use Grafana k6 threshold support to fail a run when agreed thresholds are exceeded: https://grafana.com/docs/k6/latest/using-k6/thresholds/.

## 6. Database assertions after each run

Examples (adapt names to migrations):

- no duplicate active submission for `(campaign_id, student_id)`;
- no duplicate submission items for the canonical course key;
- no submitted item references a course that is DROPPED in the exact scoped plan decision (except historical items explicitly flagged `NEEDS_REVIEW`, if the design records them historically);
- seat reservation count never exceeds capacity;
- every committed submit has the matching idempotency result and audit event;
- no outbox item remains PROCESSING beyond lease + recovery allowance;
- no transaction left idle-in-transaction for longer than the agreed threshold.

## 7. Initial thresholds (proposals pending baseline)

- Target normal request success rate >=99.5%, excluding deliberate test failures and expected validation responses.
- p95 option/session read <500ms at agreed target load.
- p95 submit <1000ms under target load, excluding subsequent email delivery.
- no duplicate/partial selections, course-drop bypass or capacity overrun.
- queue drains within agreed duration after mail provider recovers.
- no steadily increasing process RSS during soak; no OOM/restarts at approved burst.

If tests fail: stop, preserve reports, classify cause (SQL/pool/lock contention/CPU/memory/mail/Node timeout), fix one cause, rerun from baseline. Do not respond to a bottleneck by blindly increasing all pool/thread counts; that can overload the shared database and memory.

## 8. Artifacts and safety

Store a unique run directory with `k6-summary.json`, `k6-summary.txt`, resource metrics, redacted sample errors, DB invariant report, commit/build IDs and a short decision note. Redact IDs/emails/OTP/session cookies from logs and attachments before sharing.
