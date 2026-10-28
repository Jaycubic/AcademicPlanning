# PHASE 12 — Stress, Resilience, and Real-Device Testing

**Goal:** verify the full portal stack under realistic bursts and failures before using real student data. All load tests run on staging, using synthetic students and a test mail sink. Run the load generator from a separate laptop/host.

## 1. Server constraints and budget

The supplied host snapshot reports 16 logical CPUs, Intel Xeon E5620, 7.7 GiB RAM, about 4.1 GiB available at that snapshot, and 4 GiB swap. These are constrained shared-server resources, not a dedicated portal allocation. Other Node/Rust services and PostgreSQL already consume resources. Re-measure on the actual deployment before setting final capacity.

Initial conservative starting points (benchmarks must confirm or revise them):

- Rust Tokio worker threads: 2–4, configurable; do not automatically use all 16 logical CPUs.
- SQLx pool max: 6–8 connections for the new service initially, but budget the **sum of all services' pool maxima** against PostgreSQL limits.
- SMTP worker concurrency: 2–4 with bounded queue and retry schedule.
- Student request JSON body: 64 KiB maximum initially; tighter per route where possible.
- Admin report pagination: fixed page-size cap (e.g. 100); aggregate counts in SQL.
- No image OCR, media processing, `spawn_blocking` workload, large multipart bodies or unbounded in-memory selection queues.
- No per-request loading of all students/courses. Use scoped SQL and bounded result sets.

These values are starting test values, not guaranteed capacity numbers. Measure CPU, RSS, DB connections, p95/p99 latency and error rate under the full stack. The load test must include Node, Rust Electives, PostgreSQL and mail sink; isolated microbenchmarks are not sufficient.

## 2. Establish a baseline before testing

Record:

- hardware/VM/container allocation and currently available memory;
- exact source commit/build version, config profile and pool/thread settings;
- PostgreSQL version, connection limit and indexes/query plans;
- current concurrent load from the other services;
- baseline latencies at 1, 5, 10, 25 VUs;
- memory high-water mark and swap activity;
- email queue latency and send success using a test SMTP sink.

Use k6 or an equivalent external generator. Set explicit test thresholds and make the test fail when a threshold is exceeded; don't rely on visual charts alone.

## 3. Staged load plan

Run in this sequence. Values below are proposed starting test stages; the team must state the expected real launch cohort/burst before promoting.

### Stage A — Functional traffic

- 5–10 virtual users;
- request OTP, verify, load options, save draft, submit, read receipt;
- mixed valid/invalid IDs and expired OTP cases;
- establish response correctness and baseline resource use.

### Stage B — Ramp

Ramp 25 → 50 → 100 → 200 virtual users over controlled steps. Keep the flow realistic: not every VU should request OTP on every iteration. Test email throttle/outbox and DB pool at each stage.

### Stage C — Submission burst

Simulate the anticipated registration burst. Start with 2x the estimated peak concurrent students, then increase only while observing and after reviewing errors. Use a realistic mix of reads, draft saves, final submissions and retries.

### Stage D — Hot-row contention

- many students submit choices for one popular elective;
- if seat-capped, many students compete for the final seats;
- same student sends multiple concurrent submit requests;
- admin drops an option during the burst;
- campaign closes while requests are in flight.

Validate correctness by inspecting database invariants after each run, not just HTTP 200 rates.

### Stage E — Soak

Run 60 minutes at an agreed sustainable load. Watch for steadily growing RSS, task count, open connections, queue age, slow queries, lock waits, log volume and swap. Run a longer test if the registration window is expected to remain open with sustained activity.

### Stage F — Spike and recovery

Suddenly increase traffic to 2x the last stable burst for a short window; then reduce it. Verify that the service recovers, queue drains and error rate returns to baseline. Also perform controlled restart/rolling deployment in staging.

## 4. Fault injection matrix

- SMTP/mail sink slow, unavailable, rejects connection, and succeeds but times out after send.
- PostgreSQL connection exhaustion, statement timeout, lock wait, deadlock, connection reset and restart.
- Rust process restart while Node requests are in flight.
- Node proxy timeout after Rust committed but response was lost.
- Expired/stuck mail outbox lease and worker restart.
- Campaign closed mid-session.
- Course changed to `DROPPED` while page is open.
- malformed/oversized JSON and repeated OTP attempts.
- duplicate idempotency requests and a reused key with different body.
- clock boundary at campaign open/close, NTP skew investigation.
- process memory pressure while other existing services run concurrently.

Acceptance is data integrity and recovery, not simply returning a polite error.

## 5. Mobile and browser device matrix

Run Playwright emulation in CI and real device tests before launch. Minimum matrix:

- iPhone Safari: current supported iOS version and one prior supported version where feasible;
- Android Chrome: at least one mid-range Android device and current Chrome;
- desktop Chrome/Edge/Firefox as supported by the application;
- widths: 320, 360, 390, 430, tablet and desktop; portrait/landscape;
- keyboard-only navigation, 200% zoom, large font and reduced motion;
- switch Wi-Fi ↔ cellular while logged in;
- background and resume browser, reload after submission, back/forward, browser tab duplication;
- OTP copied from mail app, autofill/paste behavior and keyboard covering input;
- expired session, submit timeout and server reconciliation;
- service-worker cache inspection to prove student API responses are not cached.

Don't require a photo/camera permission. This portal does not need camera or file upload access.

## 6. Proposed initial release thresholds

These are **proposed acceptance targets**, not current measurements. Adjust only with a written reason after baseline/staging evidence:

- 99.5% or better successful functional requests excluding deliberately injected failures and expected validation errors;
- p95 read/API response under 500 ms for cached-independent normal option/session reads at the target load;
- p95 submit API under 1,000 ms under the target normal load, not counting subsequent email delivery;
- no unbounded latency growth during soak;
- no incorrect duplicate submissions, partial selections or over-capacity reservations;
- no OTP/session leakage in logs or responses;
- no repeated restart/OOM under target and agreed spike;
- test email queue drains within its agreed SLO after SMTP recovers;
- actual mobile devices complete the flow without layout or session failures.

If these targets cannot be met with stable resource use, reduce concurrency/queries, optimize SQL, revise pool settings or allocate more server resources. Do not hide failed thresholds.

## 7. Reports required

Produce one versioned run folder per test:

```text
reports/load/<date-build-scenario>/
  run-manifest.json
  k6-summary.json
  k6-summary.txt
  service-metrics.csv
  postgres-locks-and-pool.txt
  error-samples-redacted.txt
  db-invariant-checks.txt
  device-matrix.md
  decision.md
```

Never include real student IDs, emails, OTPs or session cookies in these reports.

## Acceptance gate

- [ ] Staging functional, ramp, burst, contention, soak, spike and fault tests pass.
- [ ] Load testing is run externally, not on the constrained application host.
- [ ] DB integrity assertions pass after every concurrency/fault test.
- [ ] iOS Safari and Android Chrome are tested on real devices.
- [ ] Actual resource budget accounts for every colocated service and DB pool.
- [ ] Failure/rollback decision is signed by the service owner before real student campaign.
