---
name: pm2-to-podman
description: Full on-server modernization programme for an app that runs under PM2 on the Ubuntu host, plus moving it into rootless Podman with PM2 still in charge. Use when asked to review, harden, speed up, restructure, clone-test, deploy or containerize an existing app (Node, Python or Rust) on this server, or to repeat what was done for AcademicPlanning on another app. Part A is the ten-phase programme (recon, clone database, baseline, security audit, performance, architecture review, safe deploy, host baseline, containers, documents); Part B is the PM2-to-Podman procedure. Includes the per-app ledger, a kickoff prompt, and every mistake already made.
---

# Part A: the programme (what we did for AcademicPlanning, in repeatable order)

Reference repo: `AcademicPlanning` (branch `arch/multicore-realtime-audit-service`, live checkout
`/opt/View/AcademicPlanning`). Its tooling is the template: `perf/` (clone + load + security probes), `ci/` (SAST, deps,
secrets, authz, perf gates), `ops/deploy/` (deploy, rollback, topology switch), `ops/security/` (host baseline, Redis
password, Port Guard), `ops/containers/` (Part B), `tools/codemods/`, and the documents `docs/security/HARDENING_CHANGES.md`,
`docs/architecture/*-architecture-review.md`, `*-adr-*.md`, `docs/ops/*-runbook.md`. **Copy these into the new app's repo and
adapt ports, paths and names; do not rewrite them from scratch.**

## Standing rules for the whole programme

1. **Business logic does not change.** Only speed, efficiency, security, structure. Anything that would change visible
   behaviour is *reported with evidence and left for the owner* (we left: default passwords, a hard-coded internal key,
   a never-assigned `global.io`, nondeterministic audit ordering). Behaviour-adjacent fixes ship behind a kill-switch env
   var with the old behaviour as the default.
2. **Real data is real.** Never test on the live database. Everything experimental runs on the clone (Phase 2).
3. **One app at a time, one change at a time**, each measured on the clone first, each with a rollback.
4. **Evidence over claims.** Every claim in the final report has a command and its real output. "Not run" is a valid answer.
5. **Live changes need the user's explicit go**, per step. Reading, building and clone work do not. The user types sudo;
   you do everything else over SSH (keys already work). Never ask the user to copy commands you can run.
6. **No secrets in output, commits or docs.** Env KEY names only. Files mode 600. Fresh random secrets for the clone.
7. **Commit hygiene:** `git add` explicit paths (never `git add docs` or `.`: an untracked user folder was committed that
   way once), one topic per commit, push the branch and fast-forward `main` only as the user has asked.
8. Keep a **ledger** (below) so a compacted session can resume without redoing work.

## Per-app ledger (create `docs/ops/<app>-programme.md`, update after every phase)

```
# <app> programme ledger
host/path: ...   pm2 names: ...   ports: ...   runtime: ...   dbs: ...   redis: ...   owner decisions pending: ...
| Phase | Status | Evidence (commit / command / number) | Rollback |
| 1 recon | | | |
| 2 clone | | | |
| 3 baseline | | | |
| 4 security | | | |
| 5 performance | | | |
| 6 architecture | | | |
| 7 deploy | | | |
| 8 host baseline | | | |
| 9 containers | | | |
Findings left for the owner (with evidence): ...
```

## Kickoff prompt (paste into a new session for each app)

> Use the pm2-to-podman skill. App: NAME, live at PATH on delloldserver (PM2 names: ...). Do Part A phases 1-10 in
> order. Do not change business logic. Work on the clone; ask me before each live step. Keep the ledger in docs/ops.

## Phase 1: Recon (read-only, on the server)

- **How it runs:** `pm2 describe`, `ss -ltnp`, env KEY names, `git log --oneline | head`, repo layout, languages, DBs
  (`pg_database_size`, schemas, row counts), Redis use, cron/queue/socket/singleton duties, child processes, and the other
  PM2 apps that call it (before protecting a route, check the live logs for anonymous callers: another app may depend on it).
- **Host facts:** RAM, swap, cores, **disk free** (the AcademicPlanning host was 94 % full: size every build and backup
  accordingly), kernel, who has sudo, firewall rules, other tenants of the box.
- **Route inventory:** `perf/security/route-inventory.mjs` (static) and `perf/security/route-dump.cjs` (runtime table: the
  authoritative before/after proof for refactors).
- **DB health, read-only:** `pg_stat_user_tables` (seq scans against tuples read; tiny tables read billions of times means a
  poller) and `pg_stat_user_indexes` (never-used indexes are candidates to drop, **never dropped on live without clone proof**).
- Output: the "How it runs today (measured, not assumed)" section of the architecture review.

## Phase 2: Isolated clone on the server (never touches live)

Template: `perf/server/README.md` with `setup-stress.sh`, `teardown-stress.sh`, `clone-mysql.cjs`, `mint-stress.cjs`.

| Live | Clone |
|---|---|
| app on its port | app on a separate port (5070-style; avoid 5060, `fetch()` refuses SIP ports), firewalled from the LAN |
| Postgres `X` | `X2` via `pg_dump -Fc X` piped to `pg_restore -d X2`; verify **row-count parity**, table by table |
| MySQL `Y` | `Y2` via a clone script (dump/restore, parity check) |
| shared Redis :6379 | **private Redis :6390** (otherwise clone queues and crons steal live jobs) |
| JWT/encryption secrets | fresh random per setup (live tokens are useless there, and vice versa) |
| email, outbound webhooks, third-party writes | **blanked** |

Mint a session for tests (`mint-stress.cjs`), run the clone under PM2 with its own ecosystem file, and run
`teardown-stress.sh [--drop-dbs]` when finished. The clone holds real student data: same trust level as live, never copied
off the host. Start the clone's dependencies (Redis, helper services) before the app, or it crash-loops on `ECONNREFUSED`.
Run every migration, import and risky query on the clone first.

## Phase 3: Baseline measurements (before changing anything)

- Load: `perf/load/ramp.mjs` (stepped users, 45 s steps, **each virtual user gets its own client IP via X-Forwarded-For**,
  otherwise the per-IP rate limiter produces fake 429s; it stops when p95 > 3 s or errors > 2 % twice, or host MemAvailable
  < 1.2 GB), `report.py`, `sampler.sh` (host CPU/memory per second), k6/locust smoke for CI.
- CPU: `profiler-preload.cjs` (SIGUSR2 toggles a profile) then `cpu-hotspots.mjs`. UI: crawl every route headless
  (`perf/ui/crawl.mjs`, phone emulation for mobile portals); each real bug found goes into the findings list.
- Record in the ledger: req/s, p50/p95 per endpoint, CPU per process, memory, capacity within the SLO.

## Phase 4: Security audit and fixes

Detect, fix on the clone, test, then ship with a kill-switch where behaviour could change. Log each in
`docs/security/HARDENING_CHANGES.md` as `# | finding | fix | kill switch`. Checklist (all of these were real findings):

| Area | How to detect | Fix pattern |
|---|---|---|
| Unauthenticated routes | route inventory + `ci/sec-authz.mjs` (every route declares its auth policy; a test fails on a new open route) | add the middleware; check for anonymous callers first |
| Sockets / websockets | connect without a token | verify the same JWT/session in the handshake (`SOCKET_AUTH=off` kill switch) |
| CORS reflecting any origin with credentials | read config, probe | allow-list env var, warn when unset |
| Secrets compared with `==` | grep | constant-time compare |
| Logging tokens / PII | grep logs and middleware | structured logs without payloads |
| Session binding | review fingerprinting | keyed HMAC tolerant of browser updates; one active session per user (`SINGLE_SESSION=off`) |
| SQL injection | `perf/security/sqli-probe.mjs` against the clone over every route that takes input | parameterize, allow-list sort fields, clamp page/limit, **equivalence test old vs new results** |
| Dependencies | `npm audit` + `ci/sec-deps.mjs` | semver-safe upgrades only; baseline the rest with a reason (`ci/baselines/`) |
| Undeclared dependencies | clean `npm ci`, then boot (`ci/check-undeclared-deps.mjs`) | declare them (a missing one crashed the first live deploy) |
| Secrets in git | gitleaks (`ci/sec-secrets.mjs`, `.gitleaks.toml`) | rotate; never rewrite history without asking |
| SAST gates | `ci/sec-sast.mjs` (Rules-of-Hooks, undefined identifiers) | fix, keep as a CI gate |
| Default / weak passwords | `perf/security/weak-password-audit.cjs` | **report only** (the accounts belong to people) |
| Redis without a password | `redis-cli ping` unauthenticated | `ops/security/redis-requirepass.sh` (Phase 8) |
| Hard-coded fallback keys | grep for long hex/base64 literals | if changing it alters production, **report, do not change** |
| No maintenance mode | none existed | `MAINTENANCE_MODE=on` or a flag file returns 503 |

Every fix: a test that failed first, the clone run, an env kill-switch if needed, a line in HARDENING_CHANGES.md.

## Phase 5: Performance (profile first, then fix)

Fix what the profile shows, not what looks slow: batch N+1 lookups, memoise pure per-request work (conflict maps, token
decrypt), gzip, Prometheus `/metrics`, `LOG_PRETTY=false` in production, grouped counts instead of per-row counts.
Keep an **equivalence check** whenever an algorithm is rewritten (old against new on real clone data), record before/after
in the same table as the baseline, and treat DB findings (seq-scan pollers, unused indexes) as clone-tested candidates only.
Decide native-addon-versus-service questions by crash isolation, core usage and reproducibility, then prove the choice in
shadow mode (Phase 6).

## Phase 6: Architecture review and restructure

1. Write the **measured** review (`docs/architecture/DATE-architecture-review.md`): current topology, bottleneck with
   numbers, target architecture, staged roadmap where every step ships alone.
2. Find what pins an app to one process: in-memory state (sockets, documents, locks), `global` emitters, cron owners, schema
   sync on boot. Split by **role** (`APP_ROLE=api|realtime|worker|all`, default `all` = unchanged, so going back is one
   line); `api` runs as a PM2 cluster, singletons run exactly once; share state through Redis (adapter/emitter pattern).
3. A new engine or service replacing in-process code: `ENGINE=native|service|shadow`. **Shadow** returns the old result, runs
   the new one and logs the comparison (order-insensitive when the old one is nondeterministic). Switch only after clean
   comparisons on live traffic; `ops/deploy/audit-shadow-report.sh` summarizes.
4. Folder/domain reorganisation only with **codemods** (`tools/codemods/`) that rewrite only requires whose file or target
   moved, and the **runtime route dump must be identical** before and after (we compared 802 layers / 641 routes). Fix
   path-building code (`__dirname`) and backtick requires the codemod missed.
5. Write an ADR (`*-adr-*.md`): context, decision, consequences, **measured results** (we went from about 100 to about 200
   concurrent users within the SLO with 0 errors). Re-run Phase 3 against the new topology on the clone.

## Phase 7: Deploy to live (needs the user's go)

Template `ops/deploy/`: ship a **git bundle** over scp (nothing is pushed for deploys) and run `deploy-live.sh BUNDLE BRANCH`:
backup (commit, `dist`, `node_modules`, PM2 dump), **staged `npm ci` from the lockfile**, `check-deps` (every require
resolves), build the SPA beside the live one and swap atomically, restart through the ecosystem file, wait for HTTP 200, and
**auto-roll back** if the app is not up in 180 s. `rollback-live.sh BACKUP` restores by hand. Never `pm2 reload --update-env`.
Singletons first (worker, realtime), then the API cluster. Verify the public URL from outside, not only localhost.
Our first live deploy failed on two undeclared packages and was rolled back in about 3 minutes: that is why staging exists.

## Phase 8: Host baseline (lightweight, one command, a human types sudo once)

`ops/security/install-baseline.sh` (idempotent, `--dry-run` first): Tetragon (observe-only policies; health means
`tetra status` answers within 90 s; falls back by disabling optional features and stops itself rather than crash-loop;
`bpf_jit_harden=1`, **not 2**, which stopped its programs loading on kernel 5.15), fail2ban, a sysctl drop-in, an sshd drop-in
(validated with `sshd -t` before reload), unattended-upgrades with needrestart in list-only mode (an upgrade must never bounce
databases), lynis for the baseline score, rootless podman prerequisites, `.env` owner and mode 600 (resolve symlinks with
`readlink`). Heavy tools (ClamAV, OSSEC, Wazuh) are deliberately not installed on a small server.

**Shared Redis password** (`redis-requirepass.sh`, with `--dry-run` and `--rollback`): write every app's `.env`, then
`CONFIG SET requirepass` (existing connections stay authenticated), persist to `redis.conf`, then rolling-restart each caller.
Find all callers first, in every language (we patched a Python app and a poller that had no password support). A grep that
fails under `pipefail` once aborted the script midway: use `|| true` on pure inspection greps.
**Port Guard** (`ops/security/portguard/`): compares ufw ALLOW rules with listening sockets every 15 minutes, closes openings
with no listener after a **24 h hard maximum**, keeps SSH and listed ports, and warns on database ports open to Anywhere.

## Phase 9: Containers

Part B below.

## Phase 10: Documents and final report

Update `HARDENING_CHANGES.md`, the architecture review and ADR, the runbook (deploy order, restart commands, rollback,
secrets handling) and the ledger. Final report, in this shape: 1 phases done, 2 files changed, 3 commands run with real
results, 4 not run and why, 5 findings left for the owner, 6 how to roll back each live change, 7 the user's daily commands.

## Server working habits that saved time

- Long builds (`cargo`, `vite build`, `npm ci`) run in the background. A loaded host makes `ssh` slow, so wait on the remote
  with an `until ...; do sleep N; done` loop inside one ssh command instead of polling.
- SQL over ssh: write the SQL to a local file and pipe it (`ssh host 'node ~/pgq.js -' < q.sql`); inline quotes and dollar
  signs break in nested shells. Keep a tiny read-only helper (`~/pgq.js`) that loads credentials from the app's `.env` and
  never prints them.
- `cargo` is not on the non-interactive ssh PATH: `export PATH=$HOME/.cargo/bin:$PATH`.
- Do not `scp` a file into a live git checkout and then `git merge`: the merge aborts on the dirty file. Commit and fetch.
- Check disk (`df -h /`) before builds and backups; remove `dist.old` and build targets of finished experiments.
- Verify through the real public URL and, for UI work, the in-app browser.
- If a live action is blocked by the permission system, stop, do not work around it, explain what and why, and ask for the go.

---

# Part B: PM2 to rootless Podman, PM2 still in charge

Reference implementation (copy from it, do not reinvent): `/opt/View/AcademicPlanning/ops/containers/`
(`run.sh`, `ecosystem.containers.config.js`, `cutover.sh`, `cluster-launcher.cjs`, `build-images.sh`, `Containerfile.*`,
`envfile.cjs`) and the write-up in `docs/ops/2026-11-26-security-and-containers-runbook.md` (sections 2 and 6).
Design record: `docs/architecture/2026-11-26-adr-multicore-realtime-audit-service.md`.

## The idea in one paragraph

PM2 keeps starting, stopping, restarting, logging and resurrecting at boot. The "script" PM2 runs is a small wrapper,
`run.sh <service>`, that `exec`s `podman run` **in the foreground**. So `pm2 restart X` restarts container `acp-X`,
`pm2 logs X` shows the app's stdout, `podman ps/stats/top` shows the same container, and the user never needs two
commands for one action. Podman only adds isolation (read-only root, no capabilities, memory/pid limits).
Keep PM2: the daemon is ~50 MB and runs many other apps; removing it saves nothing until every app leaves it.

## Rules for the agent (read first)

1. **Never touch live without an explicit "go" from the user for that step.** Reads, builds and clone tests are fine.
   The user types sudo passwords; you never do. Do everything else yourself over SSH, do not make them copy commands.
2. **One service at a time**, each with a health check and automatic rollback to its previous runner.
3. **Business behaviour must not change.** Same paths, same ports, same env, same uid. Containers change isolation only.
4. **Before restarting anything, read its start-up code for side effects.** Example: `sports_sync.py` truncates and
   re-copies its mirror tables on every start, and the restart triggered a full attendance rebuild. Check for
   `TRUNCATE`, "initial full sync", migrations on boot, cron catch-up jobs.
5. **Never print secrets.** List env keys with `sed -E 's/=.*/=/'`, never `grep` a `.env` for values, never `cat` it.
   (We once leaked two keys into the log with an innocent `grep ^ELECTIVES_`.) Secret files: owner = app user, mode 600.
6. **Back up before schema changes** (`pg_dump -Fc`, check with `pg_restore -l`) and use a least-privilege DB role.
7. **Singletons must never run twice** (cron owners, socket owners, schedulers): `pm2 delete` the old one first.
8. Restart only through the ecosystem file. **Never** `pm2 reload <name> --update-env` (it replaces the app's env with the
   shell's). Never `autostart: false` in the containers ecosystem (PM2 then refuses to start the app even by name):
   always start with `--only <name>` instead.
9. Report honestly what was run and what was not (podman cannot run on the Windows dev machine, so say "not run" there).

## Step 0: survey the app (10 minutes, saves hours)

```bash
pm2 describe <app> | grep -E "script path|exec cwd|interpreter|exec mode"      # how it starts
ss -ltnp | grep <pid>                                                          # ports it really listens on
sed -E 's/=.*/=/' <app>/.env | grep -vE '^#|^$' | tr '\n' ' '                  # env KEY NAMES only
grep -rnE "['\"\`]/(usr|opt|var|home|etc|mnt|srv)/[A-Za-z0-9_./-]+" <app> --include=*.js --include=*.py --include=*.rs \
  | grep -v node_modules | head -40                                            # hard-coded absolute paths!
grep -rnE "TRUNCATE|initial_full_sync|sync\(\{|migrate" <app> | head           # start-up side effects
```

Write down: runtime (Node/Python/Rust/static), ports, env file location, every absolute host path the code opens or
creates (uploads, fonts, key files, other repos), child processes it spawns (python, libreoffice, chromium...),
cluster mode?, singleton duties (crons, sockets), Redis/DB dependencies and whether they need a password.

## Step 1: one-time host prerequisites (a human runs the sudo part)

Rootless Podman 3.4 on Ubuntu 22.04 with `uidmap slirp4netns fuse-overlayfs`, `loginctl enable-linger <user>`, and cgroup
delegation of `memory pids cpu` to the user (otherwise `--memory` is silently skipped; `run.sh` detects that and logs it).
`ops/security/install-baseline.sh` does all of it. Check: `podman info | head`, `podman run --rm hello-world`.

## Step 2: images (build on the host, as the app user)

- Base `ubuntu:22.04` = same glibc/OpenSSL as the host, so host-built Rust binaries and `.node` addons run unchanged.
- **Rust**: image with only `ca-certificates tzdata libssl3`; the binary stays in the checkout and is **mounted**.
- **Node**: official tarball of the **same Node version as the host** (`node -p process.versions.node`), verified against
  `SHASUMS256.txt` inside the build. Code and `node_modules` are mounted from the checkout, not baked in.
- **Python**: `pip install --no-cache-dir --no-deps -r requirements.txt` with the host's pinned set
  (`importlib.metadata`). `--no-deps` is required: the host's own set can be internally inconsistent
  (pyasn1 0.6.4 next to pyasn1-modules 0.2.1) and pip's resolver then refuses it.
- `ENV DEBIAN_FRONTEND=noninteractive` (tzdata otherwise prompts), `USER 1000:1000`.
- Build with `bash ops/containers/build-images.sh`; images are tagged `localhost/acp-node:1`, `localhost/acp-rust:1`.
  A new app of the same runtime reuses them. Only build a new image for a new runtime or extra system packages.

## Step 3: the run wrapper (`run.sh`)

Add a `case` entry per service and keep the shared `podman run` at the bottom. Fields: `IMAGE`, `WORKDIR`, `CMD`,
`ENVFILE` (Rust: env file path; Node: empty because dotenv reads it), `MEM`, `PIDS`, `READONLY_MOUNT`, `ROLE_ENV`.
The invocation (do not weaken it):

```bash
exec podman run --rm --replace --name "acp-$SVC" \
  --network host --userns keep-id --user "$(id -u):$(id -g)" \
  --read-only --tmpfs /tmp:rw,nosuid,nodev,size=256m \
  --cap-drop all --security-opt no-new-privileges \
  --ulimit nofile=65536:65536 --log-driver k8s-file --log-opt max-size=5mb \
  -v /etc/localtime:/etc/localtime:ro -v /etc/timezone:/etc/timezone:ro \
  "${MOUNT[@]}" "${EXTRA[@]}" "${ROLE_ENV[@]}" "${LIMITS[@]}" -w "$WORKDIR" "$IMAGE" "${CMD[@]}"
```

Why each choice: `--network host` keeps ports and loopback-only binds identical (no port mapping, no new firewall
rules); `--userns keep-id --user uid:gid` makes files written by the app belong to the same user as before;
`--read-only` + tmpfs `/tmp` is the main hardening; `--cap-drop all` + `no-new-privileges` removes root powers.

Mounts:
- **Whole checkout at its own path** (`-v $REPO:$REPO:ro`; `rw` only if the app writes uploads/certificates/generated files).
- **Every hard-coded absolute path from Step 0**, at the same path. The symptom of a missing one is
  `EROFS: read-only file system, mkdir '/opt/View/...'` at load, or `ENOENT .../msttcorefonts/Times_New_Roman.ttf`.
  We needed: upload folders, a public key file, and `/usr/share/fonts`.
- **Any absolute path named by the app's env file** (the wrapper greps them out of the env file and mounts each).
- A clone/test instance that lives elsewhere still addresses *live* absolute paths: mount the live templates read-only
  and give it its own output folder, never the live one.

Env files: systemd `EnvironmentFile` strips quotes, `podman --env-file` does not. Convert with `envfile.cjs`
(tested). Node apps keep reading their own `.env` through dotenv from the mounted checkout.

Limits: set `MEM` near the old `max_memory_restart` plus headroom; a cgroup OOM kills the whole container.

## Step 4: PM2 definition (`ecosystem.containers.config.js`)

Each app: `script: run.sh`, `args: <service>`, `interpreter: 'bash'`, `cwd: <repo>`, env
`XDG_RUNTIME_DIR=/run/user/<uid>` and `DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/<uid>/bus` (rootless podman started
by PM2 at boot has no login session), `autorestart: true`, `kill_timeout: 15000` (SIGINT is forwarded by podman, so
shutdown stays graceful), `restart_delay: 5000`, `exp_backoff_restart_delay: 200`, `merge_logs`, `time`.
Use the **same PM2 name as before** so `pm2 ls` looks unchanged. Always start with `--only <name>`.

**PM2 cluster mode cannot supervise a container.** For a clustered Node app run `cluster-launcher.cjs` as the container
command: N workers share the port, dead workers respawn, a worker over `MAX_WORKER_RSS_MB` is replaced, and
`podman kill -s USR2 acp-<name>` is a rolling reload with no dropped requests (new worker listens first, then the old one
drains). `pm2 restart` restarts the whole container instead (a few seconds of downtime).

## Step 5: validate on a clone first

Run the same image against non-production data on other ports (the AcademicPlanning clone used 5070/5071, Redis 6390,
database `academicplanning2`). Start dependencies first (the clone's Redis was a stopped PM2 app and the realtime
container crash-looped on `ECONNREFUSED`). Then check:

- `/health` and any readiness endpoint, a real request, the websocket/socket handshake through the public port,
  an internal endpoint answering 401 without its key.
- The first request after a start can take seconds: **retry** checks (15 x 2 s) instead of failing once.
- Look at `pm2 logs <name> --lines 40 --nostream` and `podman ps -a`. A container that "Up"s and restarts every few
  seconds shows as a log full of start-up lines: read the newest timestamps, not the top.
- Remember the PM2 name and the container name differ (`ACPstress-ctr` runs `acp-ACPstress`): map them in any
  `podman inspect` check.

If the app has a test/acceptance suite, run it against the containerized clone (the program-change one found a real bug).

## Step 6: cutover (one service, with rollback) - needs the user's explicit go

`cutover.sh` pattern, per service:
1. Record the ports the current runner listens on.
2. Stop the old runner (systemd units: `sudo systemctl stop`, the user types the password; PM2 apps: `pm2 delete`).
   Singletons: always delete first.
3. `pm2 startOrReload ecosystem.containers.config.js --only <name>`.
4. Wait for the ports/health URL (use `/health`, which is open) **and** `running_for N`: container running and PM2
   restart count unchanged for N seconds.
5. Success: disable the old systemd unit (keep the file). Failure: delete the container app, `podman rm -f`,
   restart the old runner, return non-zero.
6. `pm2 save --force` so it comes back after a reboot (`pm2-<user>.service` resurrects PM2, PM2 starts the containers).

Order for a stack: dependencies first (audit/internal services), then singletons (worker, realtime), then the API,
then static clients. After the API, re-check the public path end to end. Undo any service with
`cutover.sh back <name>` (restores through the repo's normal ecosystem file).

## Step 7: day-to-day cheat sheet for the user

| Change | Build (unchanged, on the host) | Restart |
|---|---|---|
| Node code | none | `pm2 restart <name>`; clustered API: `podman kill -s USR2 acp-<name>` |
| Node deps | `npm ci` | restart |
| Rust | `cargo build --release` | `pm2 restart <name>` |
| Frontend | `npm run build` (build into `dist.new`, swap) | usually none |
| Python | edit | `pm2 restart <name>` (check start-up side effects first) |

Look inside: `pm2 logs <name>`, `podman ps`, `podman stats`, `podman top acp-<name>`, `podman exec -it acp-<name> sh`.

## Checklist before saying "done"

- [ ] Survey notes cover ports, absolute paths, env, singletons, start-up side effects.
- [ ] Container flags unchanged from Step 3 (read-only, cap-drop all, no-new-privileges, limits, keep-id).
- [ ] Validated on a clone: health, real request, socket path, logs clean on the newest timestamps.
- [ ] Cutover had a health check and a working rollback; `pm2 save` done; `pm2 ls` shows the same names, online.
- [ ] Public URL checked from outside; no secret printed anywhere; env files mode 600.
- [ ] The user was told how to roll back, restart and look inside, in their own commands.

## Mistakes already made (do not repeat)

| Mistake | Result | Rule |
|---|---|---|
| `autostart: false` in the containers ecosystem | PM2 never started the apps | never use it; `--only` |
| Wrapper checked container `acp-ACPstress-ctr` | validation "failed" with all services up | map PM2 name to container name |
| One socket check right after start | false failure (first request slow) | retry |
| Clone containers without the hard-coded Photos/fonts mounts | EROFS / ENOENT crash loops | mount every absolute path |
| Clone Redis not started | ECONNREFUSED loop in realtime | start dependencies first |
| `pip install` with resolver | build failed on host's inconsistent set | `--no-deps` |
| Restarting a sync app blind | its start-up truncated and re-copied tables | read start-up code first |
| `grep ^KEY= .env` | secrets in the log | key names only |
| `pm2 reload --update-env` | env replaced by the shell's | use the ecosystem file |
| `git add docs` with an untracked user folder inside | user's private files committed | add explicit paths |
