#!/usr/bin/env bash
# Move AcademicPlanning services from systemd / bare PM2 into PM2-supervised podman containers,
# ONE service at a time, each with a health check and automatic rollback.
# Run as the app user (jofrey), from the live checkout; it asks for the sudo password for systemctl.
#   bash ops/containers/cutover.sh rust            # 6 Rust services (systemd -> container)
#   bash ops/containers/cutover.sh ACPclient
#   bash ops/containers/cutover.sh validate        # the whole Node topology on the CLONE (:5070/:5071) first
#   bash ops/containers/cutover.sh topology        # rust-audit-service, ACPworker, ACPrealtime, ACPserver (api x3) in order;
#                                                  # only after 'validate' passed. ACPserver has a few seconds of downtime.
#   bash ops/containers/cutover.sh <one of those>  # a single service of the topology
#   bash ops/containers/cutover.sh back <service>  # return one service to how it ran before (PM2 ecosystem.config.js)
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../.." && pwd)
ECO="$HERE/ecosystem.containers.config.js"
RUST=(rust-planning-service rust-electives-service rust-comm-service rust-photo-service rust-masterclass-service rust-masterclass-drive-worker)

need() { command -v "$1" >/dev/null || { echo "missing: $1 (run ops/security/install-baseline.sh first)"; exit 1; }; }
need podman; need pm2; need ss
podman image exists localhost/acp-rust:1 && podman image exists localhost/acp-node:1 || bash "$HERE/build-images.sh"

ports_of_pid() { ss -ltnpH 2>/dev/null | grep -E "pid=$1," | awk '{print $4}' | sed -E 's/.*:([0-9]+)$/\1/' | sort -u; }
wait_ports() {  # wait_ports <seconds> <port...>  -> all listening
  local t=$1; shift
  for _ in $(seq 1 "$t"); do
    local ok=1; for p in "$@"; do ss -ltnH "sport = :$p" | grep -q . || ok=0; done
    [ $ok = 1 ] && return 0; sleep 1
  done; return 1
}
running_for() {  # container up and PM2 not restarting it for <seconds>
  local name=$1 secs=$2 r0; r0=$(pm2 jlist | node -e "let a=JSON.parse(require('fs').readFileSync(0));let p=a.find(x=>x.name==='$name');console.log(p?p.pm2_env.restart_time:-1)")
  sleep "$secs"
  local c="acp-${name%-ctr}"   # PM2 name ACPstress-ctr runs container acp-ACPstress
  podman container exists "$c" && [ "$(podman inspect -f '{{.State.Running}}' "$c")" = true ] || return 1
  [ "$(pm2 jlist | node -e "let a=JSON.parse(require('fs').readFileSync(0));let p=a.find(x=>x.name==='$name');console.log(p?p.pm2_env.restart_time:-1)")" = "$r0" ]
}
http_ok() { for _ in $(seq 1 "$2"); do [ "$(curl -s -o /dev/null -w '%{http_code}' "$1" || true)" = 200 ] && return 0; sleep 1; done; return 1; }

rust_cutover() {
  local svc=$1 pid ports
  if ! systemctl is-active -q "$svc"; then
    echo "[$svc] not active under systemd - starting container without a port baseline"; ports=""
  else
    pid=$(systemctl show -p MainPID --value "$svc"); ports=$(ports_of_pid "$pid" | tr '\n' ' ')
  fi
  echo "[$svc] systemd ports: ${ports:-none}; stopping unit"
  sudo systemctl stop "$svc"
  pm2 startOrReload "$ECO" --only "$svc" >/dev/null
  if { [ -z "$ports" ] || wait_ports 60 $ports; } && running_for "$svc" 20; then
    sudo systemctl disable -q "$svc"
    echo "[$svc] OK - now a container under PM2 (systemd unit disabled, file kept)"
  else
    echo "[$svc] FAILED - rolling back to systemd"; pm2 logs "$svc" --lines 30 --nostream || true
    pm2 delete "$svc" >/dev/null 2>&1 || true; podman rm -f "acp-$svc" >/dev/null 2>&1 || true
    sudo systemctl start "$svc"; return 1
  fi
}

node_cutover() {  # node_cutover <pm2 name> <url|-> <seconds> ; url "-" = no port (the worker): judged by staying up
  local name=$1 url=$2 secs=$3 up=1
  pm2 delete "$name" >/dev/null 2>&1 || true      # singletons (worker, realtime) must never run twice: delete first
  pm2 startOrReload "$ECO" --only "$name" >/dev/null
  [ "$url" = - ] || http_ok "$url" "$secs" || up=0
  if [ $up = 1 ] && running_for "$name" 15; then echo "[$name] OK - container under PM2"
  else
    echo "[$name] FAILED - back to bare PM2"; pm2 logs "$name" --lines 40 --nostream || true
    pm2 delete "$name" >/dev/null 2>&1 || true; podman rm -f "acp-$name" >/dev/null 2>&1 || true
    bare_main "$name"; return 1
  fi
}

# The production definition (cluster x3, roles, memory limits) lives in the repo's ecosystem.config.js.
bare_main() { pm2 startOrReload "$REPO/ecosystem.config.js" --only "$1" >/dev/null; }

socket_ok() {  # the API port forwards /socket.io to ACPrealtime, and the internal endpoint refuses strangers
  local port=$1 rt=$2 poll unauth
  for _ in $(seq 1 15); do   # the first request after a start can be slow: retry
    poll=$(curl -s -m 5 "http://127.0.0.1:$port/socket.io/?EIO=4&transport=polling" | head -c 8 || true)
    case "$poll" in 0\{\"sid*) break ;; esac; sleep 2
  done
  case "$poll" in 0\{\"sid*) ;; *) echo "  socket handshake through :$port FAILED ($poll)"; return 1 ;; esac
  unauth=$(curl -s -o /dev/null -w '%{http_code}' -X POST "http://127.0.0.1:$rt/internal/audit-manager" -H 'content-type: application/json' -d '{}' || true)
  [ "$unauth" = 401 ] || { echo "  internal endpoint answered $unauth without a key"; return 1; }
  echo "  socket handshake + internal-endpoint lock OK"
}

topology() {
  node_cutover rust-audit-service http://127.0.0.1:8077/health 60
  [ -f "$REPO/rust-program-change-service/.env" ] && node_cutover rust-program-change-service http://127.0.0.1:8052/health 60 || echo "[rust-program-change-service] skipped: no .env (node ops/program-change/provision.cjs env)"
  node_cutover ACPworker - 0
  node_cutover ACPrealtime http://127.0.0.1:5051/healthz 90
  echo "[ACPserver] api cluster: brief downtime while the container starts"
  node_cutover ACPserver http://127.0.0.1:5050/ 240
  socket_ok 5050 5051 || { echo "[topology] socket path broken - 'back ACPserver' / 'back ACPrealtime' restore the bare processes"; return 1; }
}

case "${1:-}" in
  rust)      for s in "${RUST[@]}"; do rust_cutover "$s" || echo "[$s] left on systemd"; done ;;
  rust-audit-service) node_cutover rust-audit-service http://127.0.0.1:8077/health 60 ;;
  rust-program-change-service) node_cutover rust-program-change-service http://127.0.0.1:8052/health 60 ;;   # new service: no systemd unit
  rust-*)    rust_cutover "$1" ;;
  ACPclient) node_cutover ACPclient http://127.0.0.1:3030/ 60 ;;
  ACPworker) node_cutover ACPworker - 0 ;;
  ACPrealtime) node_cutover ACPrealtime http://127.0.0.1:5051/healthz 90 ;;
  topology)  topology ;;
  validate)  pm2 stop ACPstress ACPstress-worker ACPstress-realtime >/dev/null 2>&1 || true
             pm2 start ACPstress-redis >/dev/null 2>&1 || true; wait_ports 20 6390 || echo '[validate] clone Redis (6390) is not up'
             for n in ACPstress-worker-ctr ACPstress-realtime-ctr ACPstress-ctr; do
               pm2 startOrReload "$ECO" --only "$n" >/dev/null; pm2 start "$n" >/dev/null 2>&1 || true   # autostart:false apps register stopped
             done
             if http_ok http://127.0.0.1:5071/healthz 90 && http_ok http://127.0.0.1:5070/ 240                 && running_for ACPstress-ctr 30 && running_for ACPstress-worker-ctr 1 && socket_ok 5070 5071; then
               for u in /api/faculty /api/roles /api/photo-portal/health; do
                 printf '  %-28s %s\n' "$u" "$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:5070$u")"; done
               echo "  api workers: $(podman exec acp-ACPstress sh -c 'pgrep -fc "node.*app.js"' 2>/dev/null || echo '?') (launcher + 3 expected: 4)"
               echo "[validate] worker, realtime and the 3-worker api container run on the clone. Next: cutover.sh topology"
             else echo "[validate] FAILED - do NOT cut over"; pm2 ls; podman ps -a --format "{{.Names}} {{.Status}}"
               for n in ACPstress-ctr ACPstress-realtime-ctr ACPstress-worker-ctr; do pm2 logs "$n" --lines 40 --nostream || true; done; fi
             pm2 stop ACPstress-ctr ACPstress-realtime-ctr ACPstress-worker-ctr ACPstress-redis >/dev/null ;;
  ACPserver) node_cutover ACPserver http://127.0.0.1:5050/ 240 ;;
  back)      s=${2:?service}; pm2 delete "$s" >/dev/null 2>&1 || true; podman rm -f "acp-$s" >/dev/null 2>&1 || true
             case "$s" in ACPserver|ACPrealtime|ACPworker|ACPclient|rust-audit-service) bare_main "$s" ;;
               *) sudo systemctl enable -q --now "$s" ;; esac; echo "[$s] back to its previous runner" ;;
  *) sed -n '2,13p' "$0"; exit 2 ;;
esac
pm2 save --force >/dev/null
