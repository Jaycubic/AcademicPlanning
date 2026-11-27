# Runbook: security baseline, Tetragon, Podman under PM2 (AcademicPlanning host)

Host: delloldserver (Ubuntu 22.04, kernel 5.15 with BTF, 16 cores, 7.9 GB RAM, disk 90 % full).
Scope: the AcademicPlanning stack only (ACPserver, ACPclient, 6 Rust services). Other apps untouched.

## 0. State on 2026-11-26 evening

| Item | State |
|---|---|
| Live code | branch `audit/security-performance-hardening` + `origin/main` (incl. "programchange") deployed at 18:19 as `deploy/20261126-181903` |
| Rollback | `bash /opt/View/AcademicPlanning/ops/deploy/rollback-live.sh ~/acp-deploy/backups/20261126-181903` (restores commit 6fb9a30, old `dist`, old `node_modules`) |
| First deploy attempt | 18:11, failed on boot (`compression`, `prom-client` not installed on live), rolled back in ~3 min. `deploy-live.sh` now stages `npm ci` from the lockfile and refuses to restart unless every dependency resolves, and auto-rolls back if the API is not up in 180 s |
| Program-change feature (from main) | Code is live; its route answers 404 until `rust-program-change-service` is built and its migration `20261121_program_change_portal.sql` is applied - neither was done (a colleague's feature, needs its owner) |
| Root-level work | **Not applied**: the server has no passwordless sudo and I do not type passwords. Everything below is one command for you |

## 1. Security baseline + Tetragon (one command, ~5 min)

```bash
cd /opt/View/AcademicPlanning
sudo bash ops/security/install-baseline.sh --dry-run   # read what it will change
sudo bash ops/security/install-baseline.sh             # apply; safe to re-run
```

What it does (all lightweight; heavy tools such as ClamAV/OSSEC/Wazuh deliberately left out):

| Tool | Why | Footprint |
|---|---|---|
| **Tetragon v1.8.0** (sha256-verified release) | eBPF runtime visibility: every exec, with ancestry, plus two observe-only policies: `acp-sensitive-files` (shadow, sudoers, SSH keys, every `.env`) and `acp-outbound-connections` (TCP to public IPs) | capped `MemoryMax=600M`, logs rotated 50 MB x 5 |
| `tetragon-pm2-alerts` | Labels each event with its **PM2 app or acp-\* container** and writes only suspicious ones to `/var/log/tetragon/alerts.log` (group `adm`, so you can read it without sudo) | `MemoryMax=100M` |
| fail2ban | bans SSH brute force (6 tries / 10 min -> 30 min ban) | ~30 MB |
| sysctl drop-in | kernel pointer/dmesg hiding, unprivileged BPF off, no ICMP redirects/source routing, SYN cookies | none |
| sshd drop-in | MaxAuthTries 4, LoginGraceTime 30, no X11; validated with `sshd -t` before reload. `--ssh-keys-only` also turns off password logins - only if every admin uses keys | none |
| unattended-upgrades | security updates daily; **needrestart in list-only mode** so an upgrade never bounces Postgres/MySQL/Redis by itself | none |
| lynis | one baseline audit -> `/var/log/lynis-acp-baseline.txt` (prints the hardening index) | on demand |
| `.env` files | today they are root-owned and world-readable; becomes owner `jofrey`, mode 600 | none |
| podman + uidmap/slirp4netns/fuse-overlayfs | rootless containers for `jofrey`, linger + cgroup delegation | daemonless |

Reading Tetragon:

```bash
tail -f /var/log/tetragon/alerts.log                    # suspicious only (shell spawned by an app, secret file read, ...)
sudo bash ops/security/tetra-pm2.sh ACPserver           # everything ACPserver and its children do, live
sudo bash ops/security/tetra-pm2.sh --all               # every PM2 app, labelled
sudo tetra tracingpolicy list                           # policies loaded and their state
```

Not changed, for you to decide: ufw rules (printed at the end), **Redis without a password** (shared by several apps:
adding `requirepass` needs every app's config changed at the same time), default passwords on 15 accounts (report in
`~/acp-stress/reports/weak-passwords.json`).

## 2. Containers, with PM2 still in charge

Design: **PM2 stays the control plane; podman provides the isolation.** Each PM2 app runs
`ops/containers/run.sh <service>`, which `exec`s `podman run` in the foreground. So:

| You type | What happens |
|---|---|
| `pm2 ls` / `pm2 monit` / `pm2 logs ACPserver` | same as today - the container's stdout is the app log |
| `pm2 restart rust-planning-service` | the container `acp-rust-planning-service` is stopped (SIGINT, graceful) and a fresh one started |
| `podman ps` / `podman stats` / `podman top acp-ACPserver` | the same containers, seen from podman |
| reboot | `pm2-jofrey.service` (already enabled) resurrects PM2, PM2 starts the containers |

You never need two commands for one action: start/stop/fix through PM2 as always; podman commands are for
looking inside. Each container: same paths, same ports (host network), same `.env`, same uid 1000, plus
`--read-only` root, `--cap-drop all`, `no-new-privileges`, private `/tmp`, memory and pid limits.

Images (built on the host, both `FROM ubuntu:22.04` = same glibc/OpenSSL as the host, one shared base layer):
`localhost/acp-rust:1` (libraries only, binaries are mounted) and `localhost/acp-node:1` (Node 22.17.1 verified
against nodejs.org SHASUMS256, python3 + the pandas/openpyxl/psycopg2 stack the Excel imports spawn, pinned to the
host's versions).

Cut-over, one service at a time, each with a health check and automatic rollback:

```bash
cd /opt/View/AcademicPlanning
bash ops/containers/build-images.sh          # ~5-10 min, ~600 MB disk
bash ops/containers/cutover.sh rust          # 6 Rust services: systemd -> container (unit disabled, file kept)
bash ops/containers/cutover.sh ACPclient
bash ops/containers/cutover.sh validate      # ACPserver image on the CLONE first (ACPstress, :5070)
bash ops/containers/cutover.sh ACPserver     # only after validate printed OK
bash ops/containers/cutover.sh back <name>   # undo for one service
```

The Rust `.env` files are converted from systemd semantics (quotes stripped) to podman's literal format by
`ops/containers/envfile.cjs`. Checked against the running services: identical values for all 159 keys of the
5 active services.

### RAM: keep PM2 or remove it?

Keep it. Measured: jofrey's PM2 daemon is 47 MB and also runs ~25 other apps, so removing it saves nothing until
every app leaves it. The cost of containers-under-PM2 is the attached `podman` client per container, roughly
25-35 MB each (about 250 MB for the 8 ACP services, ~3 % of RAM). Systemd quadlets would avoid that but need
podman >= 4.4, which Ubuntu 22.04 does not ship. Bigger RAM wins on this host: there are **five** PM2 daemons
(jofrey x2 incl. `~/.pm2-ragf`, root, `library`, `ibrah`, ~210 MB total) - consolidating those is worth more.

## 3. Deploying from now on

```bash
# laptop
git bundle create acp.bundle <branch>; scp acp.bundle server:~/acp-deploy/
# server
bash ~/acp-deploy/deploy-live.sh ~/acp-deploy/acp.bundle <branch>
```

Backs up commit + `dist` + `node_modules` + PM2 dump, stages `npm ci` from the lockfile, builds the SPA beside the
live one and swaps it, restarts, waits for HTTP 200, rolls back automatically if it does not come up.

## 4. Not verified (needs root or podman, so not runnable tonight)

* `install-baseline.sh`, Tetragon policies, `build-images.sh`, `run.sh`, `cutover.sh` have passed syntax checks
  and their pure logic is unit-tested (env conversion, Tetragon event attribution, dependency check), but have not
  been executed on the host. Run the dry run first and read its output.
* ACPserver in a container depends on the Python stack matching; `cutover.sh validate` exists to prove that on the
  clone before live is touched.

## 5. Operating the multi-core API (from 2026-11-26)

| Process | What | Restart |
|---|---|---|
| ACPserver x3 (PM2 cluster) | REST API on :5050, forwards `/socket.io` to ACPrealtime | `pm2 startOrReload ecosystem.config.js --only ACPserver` (rolling, ~6 s, no dropped requests) |
| ACPrealtime | Socket.IO + Yjs + audit locks, 127.0.0.1:5051 | `pm2 startOrReload ecosystem.config.js --only ACPrealtime` (sockets reconnect) |
| ACPworker | crons, BullMQ workers, schema sync | `pm2 startOrReload ecosystem.config.js --only ACPworker` |

* Switch: `bash ops/deploy/switch-topology.sh cluster`; back to one process: `... single` (checks + auto-fallback).
* **Do not** use `pm2 reload <name> --update-env` - it replaces the process environment with your shell's.
  Always go through `ecosystem.config.js` (it carries ACP_ROLE).
* Instances: `ACP_API_INSTANCES=4 pm2 startOrReload ecosystem.config.js --only ACPserver` (host-bound above ~3).
* **Live since 2026-11-26 22:20: `AUDIT_ENGINE=shadow`** with `rust-audit-service` (PM2, 127.0.0.1:8077). Progress:
  `bash ops/deploy/audit-shadow-report.sh`.
* Audit engine: `AUDIT_ENGINE=native` (default) | `shadow` (both, native answer returned, comparison logged:
  `pm2 logs ACPserver | grep "audit shadow"`) | `service` (needs `rust-audit-service` running with the same
  `AUDIT_INTERNAL_KEY`). Build: `cd rust-audit-service && cargo build --release`.
* Containers: see section 6.

## 6. Containers for the multi-core topology (prepared 2026-11-27, not cut over)

`ops/containers/` now mirrors `ecosystem.config.js`: `rust-audit-service`, `ACPworker`, `ACPrealtime`, `ACPserver`
(api role), `ACPclient`, plus the Rust services. Same PM2 names, so `pm2 ls` looks the same after the move.

| Service | Container | Limits | Notes |
|---|---|---|---|
| ACPserver | `node ops/containers/cluster-launcher.cjs app.js`, `ACP_ROLE=api` | 3.6 GB, 1024 pids | PM2 cluster mode cannot supervise a container, so the launcher runs the same N workers (`ACP_API_INSTANCES`, default 3) and respawns/replaces them (a worker over 1200 MB is replaced, like `max_memory_restart`) |
| ACPrealtime | `node realtime.js` | 768 MB | repo mounted read-only |
| ACPworker | `node app.js`, `ACP_ROLE=worker` | 1.8 GB | exactly one; the cutover deletes the bare one first, never two |
| rust-audit-service | acp-rust image, `.env` converted | 256 MB | loopback 127.0.0.1:8077 (host network) |

* **Rolling reload of the API, no dropped requests:** `podman kill -s USR2 acp-ACPserver` (launcher starts a new
  worker, waits until it listens, then drains the old one). `pm2 restart ACPserver` restarts the whole container.
* Order and checks, each with automatic fallback to the bare PM2 app:
  ```bash
  cd /opt/View/AcademicPlanning
  bash ops/containers/build-images.sh          # if the images are not built yet
  bash ops/containers/cutover.sh validate      # worker + realtime + 3-worker api, as containers, on the CLONE (:5070/:5071)
  bash ops/containers/cutover.sh topology      # audit service, worker, realtime, api. ACPserver: a few seconds of downtime
  bash ops/containers/cutover.sh back ACPserver   # undo one (uses ecosystem.config.js)
  ```
* After the move, deploy with `deploy-live.sh` as before but restart through
  `pm2 startOrReload ops/containers/ecosystem.containers.config.js --only <name>` (the live checkout is mounted, so
  code changes are picked up on restart).
* Verified here: launcher tests (respawn, rolling reload with zero failed probes, memory cap, stop), generated
  `podman run` arguments for each service. **Not run:** podman itself (Windows dev machine): `validate` is the proof.

## 7. Program Change portal (rust-program-change-service)

The portal UI shows "Service not configured" when `server/.env` lacks `PROGRAM_CHANGE_INTERNAL_KEY` /
`PROGRAM_CHANGE_STAFF_ASSERTION_KEY` (the Node proxy answers 503 `NOT_CONFIGURED`), and a connection error when the Rust
service is not running. Both are fixed by provisioning, once:

```bash
cd /opt/View/AcademicPlanning
pg_dump -Fc "$DBNAME" > ~/acp-deploy/backups/pre-program-change.dump        # backup first (435 MB DB)
node ops/program-change/provision.cjs env      # service .env (mode 600) + the same keys appended to server/.env
node ops/program-change/provision.cjs db       # migration (if missing) + least-privilege role pc_service + grants
cd rust-program-change-service && cargo build --release && cd ..
bash ops/containers/cutover.sh rust-program-change-service       # container under PM2, health-checked
podman kill -s USR2 acp-ACPserver                                # API workers re-read server/.env
```

Nothing to type by hand: secrets are generated (`openssl`-grade random, 32-byte keys, distinct), the DB password is a
random 24-byte value for a dedicated role. To read or change a value: `nano rust-program-change-service/.env`
(then `pm2 restart rust-program-change-service`); server-side keys are the last three lines of `server/.env`.

Security properties (checked by `ops/program-change/lib.test.cjs`, `server/tests/programChangeProxy.test.js`, cargo tests):
* Listens on 127.0.0.1 only, behind Express; `x-internal-key` compared in constant time; `/health` is the only open path.
* Staff identity = 60 s HS256 assertion (audience `program-change-service`); students use the electives session.
* DB role `pc_service`: no superuser/createdb/createrole; read-only on `studentsmajorminor`, `degreeprogressaudit`,
  `annexure`, `batch_academic_years`; only the five non-secret columns of `app.users`; `UPDATE(last_seen_at)` on
  sessions; full DML on `pc_*` except `pc_audit_event`, which is SELECT/INSERT only (plus a trigger that rejects edits).
* Container: read-only root, `--cap-drop all`, `no-new-privileges`, memory/pid limits, host network = loopback bind.
* The service never writes `studentsmajorminor` (registrar marks APPLIED after changing the source system).

**Verified 2026-11-27** (`ops/program-change/acceptance.cjs`, run against the clone database with the same binary): 35/35
checks of the guide's section 13.3 pass (submit, 409/422 rules, 5-of-10 percent rule, double vote, final authority,
withdraw, in-flight policy edit, mark-applied, append-only audit, role privileges). The run found one real bug
(`POST /student/requests` -> 500, tuple decoded with `query_scalar`), fixed in `routes/student.rs`. cargo test: 17/17.
Live: migration applied after a verified `pg_dump` (`~/acp-deploy/backups/pre-program-change-*.dump`), service in a container,
Express answers 401 "Student session required" instead of 503 "Service not configured".
Still needed from an admin in the UI before students can submit: one approver pool, one policy, one OPEN window.
