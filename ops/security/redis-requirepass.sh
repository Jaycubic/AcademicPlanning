#!/usr/bin/env bash
# Turn on a password for the shared Redis (127.0.0.1:6379) without breaking any app on this host.
#   sudo bash ops/security/redis-requirepass.sh --dry-run    # show the plan
#   sudo bash ops/security/redis-requirepass.sh              # apply
#   sudo bash ops/security/redis-requirepass.sh --rollback   # remove the password again, restore every .env
#
# Order matters and is why this is safe:
#   1. write REDIS_PASSWORD into every client's .env (running apps don't re-read it yet)
#   2. CONFIG SET requirepass  -> connections that are already open stay authenticated
#   3. persist it in /etc/redis/redis.conf
#   4. restart each client, one by one, so it reconnects WITH the password; check it came back
#   5. verify: no-auth commands are refused, every client process is connected again
# Inventory (2026-11-26): all 42 connections belong to jofrey's processes listed below; ACP, STS, FlameHealth,
# Telecom and the Council/Awards apps already pass REDIS_PASSWORD to their clients (3 files patched today:
# STS studentData.py + chatbot.py, FlameHealth service/logPoller.js). rust-nightout reads only REDIS_URL.
set -euo pipefail
MODE=apply; case "${1:-}" in --dry-run) MODE=dry ;; --rollback) MODE=rollback ;; "") ;; *) echo "unknown option $1"; exit 2 ;; esac
[ "$(id -u)" = 0 ] || { echo "run with sudo"; exit 1; }
APP_USER=${SUDO_USER:-jofrey}
CONF=/etc/redis/redis.conf
PWFILE=/etc/redis/requirepass.secret
STAMP=$(date +%Y%m%d-%H%M%S)
V=/opt/View

ENVS=(
  $V/AcademicPlanning/server/.env
  $V/AcademicPlanning/.env
  $V/AcademicPlanning/rust-photo-service/.env
  $V/AcademicPlanning/rust-sports-attendance-service/.env
  $V/StudentTrackingSystem/server/.env
  $V/StudentTrackingSystem/rust-comm-service/.env
  $V/FlameHealth-Suite/server/.env
  $V/FlameHealth-Suite/server/hms-sync/.env
  $V/TelecomDashboard/dashboard-backend/api/.env
  $V/FlameAwards/server/.env
  $V/StudentCouncil/server/.env
  $V/FlameStudentCouncil/server/.env
)   # AcademicPlanning/rust-comm-service/.env is a symlink to server/.env
URL_ENVS=($V/StudentTrackingSystem/rust-comm-service/.env)      # rust-nightout-service: password in REDIS_URL
PM2_APPS=(DashBackend StudentDataServer STSserver FLAMEserver ACPserver)   # quick ones first, ACPserver (~100 s boot) last
UNITS=(hms-sync rust-nightout-service rust-photo-service rust-comm-service rust-sports-attendance-service)

pm2u() { runuser -u "$APP_USER" -- env PM2_HOME="/home/$APP_USER/.pm2" pm2 "$@"; }
rc()   { if [ -n "${PW:-}" ]; then REDISCLI_AUTH="$PW" redis-cli --no-auth-warning -h 127.0.0.1 -p 6379 "$@"
         else redis-cli -h 127.0.0.1 -p 6379 "$@"; fi; }   # an empty REDISCLI_AUTH sends AUTH "" -> WRONGPASS

set_env() {  # set_env <file> <KEY> <value> : replace or append, keep owner/mode, back up once per run
  python3 - "$1" "$2" "$3" "$STAMP" <<'PY'
import os, re, shutil, sys
f, key, val, stamp = sys.argv[1:]
real = os.path.realpath(f)
bak = f"{real}.bak-redis-{stamp}"
if not os.path.exists(bak): shutil.copy2(real, bak)
st = os.stat(real)
lines = open(real, encoding='utf-8', errors='surrogateescape').read().split('\n')
pat = re.compile(rf'^\s*(export\s+)?{re.escape(key)}\s*=')
out, done = [], False
for l in lines:
    if pat.match(l):
        if not done: out.append(f'{key}={val}'); done = True
        continue
    out.append(l)
if not done:
    if out and out[-1] == '': out.insert(len(out) - 1, f'{key}={val}')
    else: out.append(f'{key}={val}')
open(real, 'w', encoding='utf-8', errors='surrogateescape').write('\n'.join(out))
os.chown(real, st.st_uid, st.st_gid); os.chmod(real, st.st_mode & 0o7777)
PY
}

restarts() { pm2u jlist | python3 -c "import json,sys;a=[p for p in json.load(sys.stdin) if p['name']=='$1'];print(a[0]['pm2_env']['restart_time'] if a and a[0]['pm2_env']['status']=='online' else 'down')"; }
wait_pm2() {  # online and not restarting for 15 s; ACPserver must also answer HTTP 200
  local n=$1 r0 r1
  for _ in $(seq 1 30); do [ "$(restarts "$n")" != down ] && break; sleep 1; done
  r0=$(restarts "$n")
  if [ "$n" = ACPserver ]; then
    for _ in $(seq 1 240); do [ "$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:5050/)" = 200 ] && break; sleep 1; done
  fi
  sleep 15
  r1=$(restarts "$n")
  [ "$r0" != down ] && [ "$r0" = "$r1" ]
}

client_pids() { ss -tnpH "dport = :6379" | grep -oE 'pid=[0-9]+' | cut -d= -f2 | sort -u; }
# "|| true": no match is the good case, and with pipefail it would abort the run (it did on 2026-11-26).
auth_errors() { { grep -hiE "NOAUTH|WRONGPASS|invalid password|Authentication required" "$@" 2>/dev/null || true; } | tail -3; }

if [ $MODE = rollback ]; then
  echo "== rollback"
  PW=$(cat "$PWFILE" 2>/dev/null || true); rc CONFIG SET requirepass ""
  sed -i '/^requirepass /d' "$CONF"
  for f in "${ENVS[@]}"; do r=$(realpath "$f"); b=$(ls -1t "$r".bak-redis-* 2>/dev/null | tail -1) && cp -p "$b" "$r" && echo "restored $r"; done
  for a in "${PM2_APPS[@]}"; do pm2u restart "$a" >/dev/null && echo "restarted $a"; done
  for u in "${UNITS[@]}"; do systemctl is-active -q "$u" && systemctl restart "$u" && echo "restarted $u"; done
  echo "Redis is open again (no password)."; exit 0
fi

if [ -s "$PWFILE" ]; then PW=$(cat "$PWFILE")
else PW=$(openssl rand -hex 24); [ $MODE = apply ] && { install -m 0600 -o root -g root /dev/null "$PWFILE"; printf '%s' "$PW" > "$PWFILE"; }; fi
URL="redis://:$PW@127.0.0.1:6379"

echo "== 0. before"
BEFORE=$(client_pids | tr '\n' ' '); echo "client pids: $BEFORE"
for p in $BEFORE; do echo "  $p $(tr '\0' ' ' < /proc/$p/cmdline | cut -c1-90)"; done
if [ $MODE = dry ]; then
  echo "== plan"; printf '  set REDIS_PASSWORD in %s\n' "${ENVS[@]}"; printf '  set REDIS_URL (with password) in %s\n' "${URL_ENVS[@]}"
  echo "  CONFIG SET requirepass <48 hex chars, stored in $PWFILE (root 600)>; add 'requirepass' to $CONF"
  printf '  restart PM2 app %s\n' "${PM2_APPS[@]}"; printf '  restart unit %s (if active)\n' "${UNITS[@]}"
  exit 0
fi

echo "== 1. .env files"
for f in "${ENVS[@]}"; do [ -e "$f" ] || { echo "  skip (missing) $f"; continue; }; set_env "$f" REDIS_PASSWORD "$PW"; echo "  REDIS_PASSWORD -> $f"; done
for f in "${URL_ENVS[@]}"; do [ -e "$f" ] && set_env "$f" REDIS_URL "$URL" && echo "  REDIS_URL -> $f"; done
# They now hold the password: readable only by the user every one of these apps runs as.
for f in "${ENVS[@]}"; do [ -e "$f" ] || continue; r=$(realpath "$f"); chown "$APP_USER:$APP_USER" "$r"; chmod 600 "$r"; done

echo "== 2. Redis requires the password from now on (open connections stay authenticated)"
PW_SAVE=$PW; PW="" rc CONFIG SET requirepass "$PW_SAVE" >/dev/null; PW=$PW_SAVE

echo "== 3. persist in $CONF"
cp -p "$CONF" "$CONF.bak-redis-$STAMP"
if grep -qE '^requirepass ' "$CONF"; then sed -i "s|^requirepass .*|requirepass $PW|" "$CONF"; else printf '\nrequirepass %s\n' "$PW" >> "$CONF"; fi
chmod 640 "$CONF"

echo "== 4. rolling restart"
FAILED=()
for u in "${UNITS[@]}"; do
  systemctl is-active -q "$u" || { echo "  $u inactive - .env updated only"; continue; }
  systemctl restart "$u"; sleep 5
  if systemctl is-active -q "$u"; then echo "  $u OK"; else echo "  $u FAILED"; FAILED+=("$u"); journalctl -u "$u" -n 5 --no-pager -o cat; fi
done
for a in "${PM2_APPS[@]}"; do
  pm2u restart "$a" >/dev/null
  if wait_pm2 "$a"; then echo "  $a OK"; else echo "  $a FAILED"; FAILED+=("$a"); fi
  e=$(auth_errors "/home/$APP_USER/.pm2/logs/${a// /-}-error.log"); [ -n "$e" ] && echo "    auth errors: $e"
done

echo "== 5. verify"
echo "  without password: $(PW='' rc PING 2>&1 | head -1)   (expected NOAUTH)"
echo "  with password:    $(rc PING)"
sleep 10
AFTER=$(client_pids | tr '\n' ' ')
echo "  clients connected: $(echo $AFTER | wc -w) processes (before: $(echo $BEFORE | wc -w))"
for p in $AFTER; do echo "    $(tr '\0' ' ' < /proc/$p/cmdline | cut -c1-80)"; done
pm2u save --force >/dev/null
if [ ${#FAILED[@]} -gt 0 ]; then echo "FAILED: ${FAILED[*]} - run with --rollback if they do not recover"; exit 1; fi
echo "done. Password file: $PWFILE (root only). redis-cli: sudo REDISCLI_AUTH=\$(sudo cat $PWFILE) redis-cli ping"
