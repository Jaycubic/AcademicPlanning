---
name: pm2-to-podman
description: Move an app that runs under PM2 into a rootless Podman container while PM2 stays the control plane (pm2 start/stop/restart/logs keep working). Use when asked to containerize, "put in podman", harden, or isolate a Node, Python or Rust app on the Ubuntu host that already runs PM2. Covers images, the run wrapper, PM2 config, cutover with automatic rollback, validation on a clone, secrets, and every mistake we hit doing this for AcademicPlanning.
---

# PM2 -> rootless Podman, PM2 still in charge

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
