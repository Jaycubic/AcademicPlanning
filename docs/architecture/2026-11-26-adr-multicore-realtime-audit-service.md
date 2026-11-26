# ADR: use every core (api cluster + realtime + worker) and move the audit engine out of process

Date: 2026-11-26 · Status: accepted · Branch: `arch/multicore-realtime-audit-service`
Constraint (owner): business behaviour must not change; only speed, isolation, security.

## Context (measured)
* One Node process serves everything: 82-100 % of ONE core under load, host load 4 of 16; ceiling ~92 req/s.
* PM2 cluster mode cannot simply be switched on. Three things live in a single process's memory:
  1. **Socket.IO + Yjs** (`socket.js`): `y-socket.io` keeps documents in memory; a second process would hold a
     diverging copy.
  2. **`io.emit` from controllers** (StudentController, taskController, 6 audit controllers, MajorMinorDashboard):
     with several processes an emit only reaches clients connected to that process.
  3. **`AuditManager`** (`utils/AuditManager.js`): the "one audit per type+batch" lock and the progress bars
     are entries in the in-memory Yjs doc `audit-tracker`. Two processes = two locks = the same audit twice.
* Already cluster-safe: rate limits, login lockout and sessions (Redis); maintenance mode (file); token memo and
  `scopeCache` (per-process, TTL-bounded, never invalidated cross-request in production).
* Found, unchanged here: `planningWorker.js` and `annexureStudentCoursesController.js` emit through `global.io`,
  which nothing ever assigns - those pushes have never been sent. (Fixing that changes behaviour: owner's call.)
* The native audit engine (napi, `server/audit-engine-native`) is called **synchronously** at 10 call sites: every
  audit run blocks that Node process's event loop for its whole duration (50 ms - seconds), and each process
  that loads it spawns its own 8-thread Rayon pool. Its `.node` binary is built on the host and not in git.

## Decision
### 1. Four roles, one codebase (`ACP_ROLE`)
| Role | Process | Does | Instances |
|---|---|---|---|
| `api` | ACPserver | HTTP API. `getIo()` returns a Redis **emitter**; `AuditManager` is a client of the realtime process; `/socket.io` (HTTP + WebSocket upgrade) is proxied to the realtime port. No `sequelize.sync()`. | PM2 **cluster**, N (default 3) |
| `realtime` | ACPrealtime | Socket.IO + Yjs + the one `AuditManager`, Redis **adapter** so emits from any process reach every client; internal endpoint for AuditManager ops on 127.0.0.1 only. | exactly 1 |
| `worker` | ACPworker | crons, BullMQ workers, startup audit, `sequelize.sync()`. Emits through the Redis emitter. | exactly 1 |
| `all` | (default) | everything in one process, exactly as today | 1 |

`all` stays the default, so nothing changes until the PM2 config says otherwise, and going back is one line.
The frontend already connects with `transports: ['websocket']`, so no sticky sessions are needed.

### 2. AuditManager becomes cluster-safe without changing its semantics
The realtime process owns the doc (single writer, as today). In `api`/`worker` roles `getAuditManager()` returns
a client with the same four methods; `acquireLock` resolves to the same boolean, and the progress/release calls
are sent in order per audit key. Call sites `await` it (7 controllers). Locks stay where users see them (Yjs doc).

### 3. Audit engine -> `rust-audit-service` (independent microservice), with a shadow-compare rollout
Chosen over "keep napi, make it async" because:
* **Isolation**: a panic in a napi addon aborts the whole Node process (every in-flight request on it); in a
  service it is one failed HTTP call.
* **Cores**: with an API cluster, N processes would each own an 8-thread Rayon pool (24+ threads fighting for
  16 cores). One service = one bounded pool, sized once.
* **Reproducible**: built with `cargo build` from git like the other 7 Rust services, no host-only napi artifact,
  and it fits the Podman/PM2 container plan.
* The interface is already JSON-string in / JSON-string out, so HTTP adds only a loopback copy (~ms).
The engines' source stays where it is and is compiled into both the addon and the service (`#[path]`), so there
is one implementation. Node chooses with `AUDIT_ENGINE=native | service | shadow` (`shadow` = run both, return the
native result, log any difference) - shadow on the clone first, then `service`.

## Consequences / rollout
1. Stress clone: `ACP_ROLE` split + cluster + `AUDIT_ENGINE=shadow`; ramp test; compare with the single process.
2. Live: same, one change at a time, each with `deploy-live.sh` (backup + auto-rollback).
3. Memory budget: 3 API x ~300 MB + realtime ~200 MB + worker ~300 MB ~ 1.4 GB (today 1 x ~350-1000 MB).

## Results (measured on the production host, clone data, 2026-11-26)

### Throughput and latency (same 19 endpoints, 45 s steps, SLO p95 <= 3 s)
| Concurrent users | Live code (6fb9a30) | Branch, 1 process | **3 x api + realtime + worker** |
|---|---|---|---|
| 25  | 42 req/s, p95 2.6 s | 88 req/s, p95 0.60 s | **150 req/s, p95 0.43 s** |
| 50  | 41 req/s, p95 5.4 s (broken) | 92 req/s, p95 1.07 s | **157 req/s, p95 0.71 s** |
| 100 | 41 req/s, p95 9.8 s (broken) | 90 req/s, p95 2.1 s | **157 req/s, p95 1.26 s** |
| 200 | - | 93 req/s, p95 5.0 s (broken) | **165 req/s, p95 2.2 s** |
| 300 | - | - | 149 req/s, p95 3.8 s (broken) |
* Capacity within SLO: ~30 (live) -> ~100 (1 process) -> **~200 concurrent users**; 0 errors at every step.
* API instances peaked at ~75 % CPU each (no longer one saturated core); host load reached 15 of 16 cores
  (Postgres, MySQL and the load generator share the box) - the ceiling is now the host, so 3 instances is right.
* Memory under peak: 3 API instances 2.1 GB together, realtime ~100 MB, worker ~330 MB.
* The live ACPserver next door: median 5 ms, peak 61 ms during the 300-user step.
* `pm2 reload` of the api cluster: 6 s, 0 failed requests (probe every 0.5 s).

### Correctness
* `perf/server/cluster-e2e.cjs` on the clone: authenticated WebSocket through the API port reaches realtime;
  9/9 `io.emit` from round-robined API instances reach the client; one audit lock for the whole cluster;
  internal endpoint refuses requests without the key.
* Folder reorganisation: runtime route table (`perf/security/route-dump.cjs`) **identical** before/after -
  802 layers, 641 routes, same methods, paths, handler names and mount order. Frontend: vite build on Windows
  and Linux, vitest 117/117.
* Audit engine, `AUDIT_ENGINE=shadow`, 3 batches, every UG audit: 33 comparisons, all the same content
  (24 byte-identical, 9 same items in another order). The native addon itself returns a different item order on
  every run (5 runs, same input -> 5 distinct outputs: Rust HashMap iteration inside joined text fields such as
  `"Failed: LITR111 (R), COMS101 (R)"`). Pre-existing; making it deterministic would change visible text, so it is
  left for the owner to decide.

### Found and not changed (behaviour)
* `planningWorker.js` and `annexureStudentCoursesController.js` emit through `global.io`, never assigned: those
  progress pushes have never been sent. With the Redis emitter they could be (`getIo()` works in every role).
* Audit result order inside detail strings is random run-to-run (above).
