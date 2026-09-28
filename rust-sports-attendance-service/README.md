# Rust Sports Attendance Microservice (`rust-sports-attendance-service`)

Dedicated, resource-bounded Rust microservice replacing the heavy sports-attendance generation loop from Node.js.

---

## Key Characteristics & Design Invariants

- **Sequential Student Processing**:
  - `MAX_CONCURRENT_STUDENTS = 1` (Only 1 student undergoing rebuild at a time).
  - Bounded memory footprint (~20-35 MB RSS) tailored for servers with constrained RAM.
- **Concurrent Internal I/O**:
  - Independent reads per student (punches, schedules, course sessions, overrides) execute concurrently across the database pool using `tokio::try_join!`.
- **Atomic Writes**:
  - Transactional `DELETE` + bulk `INSERT` per student.
  - Active manual overrides from `app.sports_attendance_overrides` (`is_active = true`) are strictly protected from deletion and recreation.
  - In case of any error, the transaction rolls back cleanly, leaving previous attendance records completely intact.
- **Fault-Tolerant Checkpoint & Retries**:
  - Failed student rebuilds are tracked in Redis set `attendance:failed_students` and retried every cycle.
  - The `lastSyncSportsAttendance` checkpoint advances only when all detected students succeed.
- **Distributed Redis Lock**:
  - Atomic lock on key `attendance:generation:lock` prevents overlapping generation cycles across multi-node or multi-process deployments.
  - Safe release via Lua script guarantees ownership verification.
  - Publishes `attendance:is_running` to Redis so Node.js services can await completion without blocking.

---

## Directory Structure

```text
rust-sports-attendance-service/
├── Cargo.toml
├── .env.example
├── Makefile
├── deploy/
│   └── rust-sports-attendance-service.service
└── src/
    ├── main.rs                 # Bootstrap, background scheduler, HTTP server
    ├── config.rs               # Environment variable loading
    ├── db.rs                   # PostgreSQL connection pool (sqlx)
    ├── redis_pool.rs           # Redis connection pool (deadpool-redis)
    ├── lock.rs                 # Distributed Redis lock with Lua release
    ├── checkpoint.rs           # lastSyncSportsAttendance & failure queue
    ├── scheduler.rs            # Scheduled generation loop (every 2 mins, IST)
    ├── attendance/
    │   ├── mod.rs              # Domain types and data bundles
    │   ├── detector.rs         # Incremental change detection across DB tables
    │   ├── reader.rs           # Concurrent I/O student data loader
    │   ├── engine.rs           # Pure in-memory attendance computation & override filtering
    │   ├── rebuilder.rs        # Orchestrator for single student rebuild
    │   └── writer.rs           # Transactional atomic delete + bulk insert
    └── api/
        ├── mod.rs              # HTTP routing & X-Internal-Key authentication
        ├── health.rs           # GET /health
        ├── status.rs           # GET /api/sports/status
        └── trigger.rs          # POST /api/sports/trigger
```

---

## Configuration (`.env`)

Copy `server/.env` to `rust-sports-attendance-service/.env` and add:

```env
# Internal port (default: 8088)
RUST_SPORTS_PORT=8088

# Shared secret for internal API calls (X-Internal-Key)
RUST_INTERNAL_KEY=8f3a1d9e2b7c4f0a5e8d1b4c7f2e9a3d6b0c5e8f1a4d7b2c9e0f3a6d1b4e7c2a

# Student rebuild concurrency (keep at 1)
MAX_CONCURRENT_STUDENTS=1

# Maximum PostgreSQL connections (keep at 6)
DB_POOL_MAX=6

# Interval between runs in seconds (default: 120 = 2 minutes)
SCHEDULE_INTERVAL_SECS=120

# Lock TTL in seconds (default: 180)
LOCK_TTL_SECS=180
```

---

## Deployment on Linux Server

```bash
# 1. Build release binary
make build

# 2. Install systemd service unit (first time)
make install

# 3. Start service
make start

# 4. Check status and logs
make status
make logs

# 5. Verify health
make health
```

---

## Cutover from Node.js

Once the Rust service is running and verified:
1. In `server/.env`, set:
   ```env
   DISABLE_NODE_SPORTS_ATTENDANCE_CRON=true
   ```
2. Restart the Node server. Node's `waitForRebuildComplete()` will automatically monitor the Rust service via Redis.
