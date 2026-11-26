# Architecture review and roadmap - Academic Management System (ACP)

Date: 2026-11-26. Basis: load tests and CPU profiles of the deployed code on the production host against a
byte-identical clone (`academicplanning2` / `studenttracking2`), static review, live PM2/OS configuration.
Business rules are out of scope: every change below keeps request/response behaviour identical.

## 1. How it runs today (measured, not assumed)

```
 browser ── cloudflared ── ACPclient (server/serverClient.js, static SPA) 
                     └──── ACPserver (server/app.js, ONE Node process, fork mode)
                              ├─ 94 route files / 132 controllers (HTTP API)
                              ├─ Socket.IO + Yjs collaboration (state in process memory)
                              ├─ 31 node-cron jobs (cache warmers every 5-60 min, audits, sync)
                              ├─ 5 BullMQ workers (imports, repair, certificates, feedback, planning)
                              └─ worker_threads for audits
        Postgres academicplanning (433 MB) · MySQL studenttracking (71 MB) · Redis (shared with other apps)
        6 Rust services (planning, electives, photo, comm, masterclass, sports-attendance) behind the Node proxy
 Host: delloldserver, 16 cores, 7.9 GB RAM (2 GB swap in use), disk 88 % full, ~15 other PM2 apps.
```

| Finding | Evidence | Risk |
|---|---|---|
| **Throughput ceiling ≈ 42 req/s**, p95 > 3 s from ~30 concurrent users | step ramp 5→100 VUs, baseline report | Exam/registration peaks queue for seconds; looks like "the system hangs" |
| **One CPU core does everything** (API process 88-100 % CPU, host load 3 of 16) | sampler during ramp | 15 cores idle while users wait |
| **PM2 kills ACPserver at 400 MB** (`max_memory_restart` 419430400) but it reaches **1,020 MB RSS under load** | `pm2 jlist`, sampler | Under load the live API is restarted repeatedly; in-flight requests are dropped (31 restarts on record) |
| **No graceful shutdown** (no SIGTERM/SIGINT handler) | `server/app.js` | Every deploy / restart cuts requests mid-flight |
| **~50 s to start listening** (`sequelize.sync()` over ~130 models + startup audit before `listen`) | stress instance boot | Each restart = ~1 min outage |
| **Repo `ecosystem.config.js` is not what runs** (says port 5000, 1 GB heap; live was started by hand) | `pm2 describe` vs file | Configuration drift; nobody can reproduce prod |
| **Deploy is not reproducible from git**: napi `audit-engine-native` build, mediapipe assets, `.env` exist only on the host | clean checkout crashed | Losing the host = losing the system |
| Per-request CPU: CryptoJS AES token decrypt (11 % CPU), faculty list N+1 (300 queries/page, 8 %) | CPU profile | fixed on branch |
| Cache-warming crons rebuild whole tables every 5-10 min in the API event loop | profile; 3.5 M seq scans on `sports_attendance` | periodic latency spikes |
| SQL built by string concatenation | injection probe + review | fixed for sports attendance; probe report lists the rest |
| 15/41 accounts on well-known default passwords (incl. 2 admin, 1 SportsSuperAdmin); email OTP is the only real factor | weak-password audit on clone | account takeover via mailbox |

## 2. Target architecture (built to last)

Principles: one codebase, processes with one job each, everything needed to run is in git, every limit is
configured in code, every change is measured on the clone before production.

```
 cloudflared ──> ACPclient (static)            
             └─> ACPserver  ACP_ROLE=api     x N (cluster, later; step 4)   HTTP + Socket.IO
                 ACPworker  ACP_ROLE=worker  x 1                            crons + BullMQ + audits
                 Rust services (unchanged)
 Postgres / MySQL / Redis (dedicated Redis DB index or instance for ACP)
```

### Roadmap (each step shippable on its own, each measured on the clone first)
1. **Done on branch** - security fixes, faculty N+1, token decrypt memo, ACP_ROLE switch, graceful shutdown.
2. **Codify the runtime**: replace the stale `ecosystem.config.js` with the real apps (ACPserver, ACPclient,
   Sports, MjMnImport), `max_memory_restart: 1536M`, `kill_timeout: 3000`, `node_args: --max-old-space-size=1536`.
   Deploy with `pm2 startOrReload ecosystem.config.js` only.
3. **Split the worker**: `ACPworker` with `ACP_ROLE=worker`, `ACPserver` with `ACP_ROLE=api`. No behaviour change
   (crons/workers never use Socket.IO - verified).
4. **Horizontal API**: Socket.IO Redis adapter + `@socket.io/redis-emitter`, Yjs persistence through Redis (y-redis)
   so collaboration state is not tied to one process; then `ACPserver` in PM2 cluster mode (4 instances).
   Until this lands, cluster mode would break live collaboration and progress pushes - do not enable it.
5. **Reproducible builds**: build `audit-engine-native` in CI (`napi build`) and ship it as an artifact; move
   mediapipe assets to a versioned download step; `.env.example` complete; a `make deploy` / script that goes
   from a clean checkout to a running system.
6. **Data access rules**: no string-built SQL (semgrep rule in `ci/sec-sast.mjs` blocks `'${` inside SQL);
   pagination required on list endpoints (342 unbounded `findAll`); replace polling crons with event-driven
   cache invalidation where the data has a single writer.
7. **Observability**: `/metrics` + Grafana (branch), alert on p95, event-loop lag, RSS, restarts.

## 3. Repository layout (target)

```
server/
  app.js                    composition root only (middleware, mounts, role)
  runtime/                  role, shutdown, (next) config loading
  security/                 auth primitives (fingerprint, sessions, tokens)
  modules/<domain>/         routes.js  controller.js  service.js  queries.js  __tests__/
      planning/ sports/ faculty/ students/ audits/ feedback/ electives/ ...
  models/                   Sequelize models (shared)
  jobs/                     cron + BullMQ worker entry points (ACP_ROLE=worker)
  scripts/                  operational scripts; scripts/legacy for one-offs
Code/src/
  features/<domain>/        pages + components + services per domain
  shared/                   design system, hooks, api client
docs/  ci/  perf/  rust-*/  tools/
```

Migration rule: move one domain at a time (routes+controller+service together), keep the old path as a
one-line re-export for one release, run the full suite and the clone load test, then delete the shim.
Step 0 (done): design docs moved to `docs/electives-portal/`, unreferenced root scripts to `server/scripts/legacy/`.
