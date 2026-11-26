#!/usr/bin/env bash
# Switch the live AcademicPlanning API between the single process and the multi-core topology.
#   bash ops/deploy/switch-topology.sh cluster    # ACPworker + ACPrealtime + ACPserver (cluster x ACP_API_INSTANCES)
#   bash ops/deploy/switch-topology.sh single     # back to one ACPserver doing everything (ACP_ROLE unset = all)
# Every step is checked; a failed check returns to `single` automatically.
# Use this (or `pm2 startOrReload ecosystem.config.js`) - never `pm2 reload <name> --update-env`, which replaces
# the process environment with your shell's.
set -euo pipefail
REPO=${ACP_REPO:-/opt/View/AcademicPlanning}
ECO="$REPO/ecosystem.config.js"
ENVF="$REPO/server/.env"
PORT=$(grep -E '^PORT=' "$ENVF" | cut -d= -f2 | tr -d '\r"' || true); PORT=${PORT:-5050}
RT_PORT=$(grep -E '^REALTIME_PORT=' "$ENVF" | cut -d= -f2 | tr -d '\r"' || true); RT_PORT=${RT_PORT:-5051}

http_ok() { for _ in $(seq 1 "$2"); do [ "$(curl -s -o /dev/null -m 3 -w '%{http_code}' "$1" || true)" = 200 ] && return 0; sleep 1; done; return 1; }

single() {
  echo "== single process"
  pm2 delete ACPserver ACPrealtime ACPworker >/dev/null 2>&1 || true
  (cd "$REPO/server" && pm2 start app.js --name ACPserver --max-memory-restart 1G --kill-timeout 3000 >/dev/null)
  http_ok "http://127.0.0.1:$PORT/" 240 && echo "ACPserver (all) answering on :$PORT" || echo "ACPserver NOT answering - check pm2 logs ACPserver"
  pm2 save --force >/dev/null
}

cluster() {
  echo "== multi-core topology"
  grep -q '^REALTIME_INTERNAL_KEY=' "$ENVF" || { printf '\nREALTIME_INTERNAL_KEY=%s\n' "$(openssl rand -hex 24)" >> "$ENVF"; echo "added REALTIME_INTERNAL_KEY to server/.env"; }
  chmod 600 "$ENVF"
  pm2 startOrReload "$ECO" --only ACPworker >/dev/null
  pm2 startOrReload "$ECO" --only ACPrealtime >/dev/null
  http_ok "http://127.0.0.1:$RT_PORT/healthz" 60 || { echo "ACPrealtime did not come up"; single; exit 1; }
  echo "ACPrealtime healthy on 127.0.0.1:$RT_PORT"
  # Replace the single ACPserver (fork, role all) with the api cluster. API instances do not sync the schema,
  # so they listen within seconds; the worker syncs in the background.
  pm2 delete ACPserver >/dev/null 2>&1 || true
  pm2 startOrReload "$ECO" --only ACPserver >/dev/null
  http_ok "http://127.0.0.1:$PORT/" 90 || { echo "API cluster did not come up"; single; exit 1; }
  local poll; poll=$(curl -s -m 5 "http://127.0.0.1:$PORT/socket.io/?EIO=4&transport=polling" | head -c 8)
  case "$poll" in 0\{\"sid*) echo "socket handshake through :$PORT reaches ACPrealtime" ;;
    *) echo "socket path broken ($poll)"; single; exit 1 ;; esac
  local unauth; unauth=$(curl -s -o /dev/null -w '%{http_code}' -X POST "http://127.0.0.1:$RT_PORT/internal/audit-manager" -H 'content-type: application/json' -d '{}')
  [ "$unauth" = 401 ] || { echo "internal endpoint answered $unauth without key"; single; exit 1; }
  pm2 save --force >/dev/null
  pm2 ls | grep -E 'ACPserver|ACPrealtime|ACPworker' | awk -F'│' '{print $3, $5, $8, $10}'
  echo "done. back to one process: bash $0 single"
}

case "${1:-}" in cluster) cluster ;; single) single ;; *) sed -n '2,7p' "$0"; exit 2 ;; esac
