#!/usr/bin/env bash
# Move AcademicPlanning services from systemd / bare PM2 into PM2-supervised podman containers,
# ONE service at a time, each with a health check and automatic rollback.
# Run as the app user (jofrey), from the live checkout; it asks for the sudo password for systemctl.
#   bash ops/containers/cutover.sh rust            # 6 Rust services (systemd -> container)
#   bash ops/containers/cutover.sh ACPclient
#   bash ops/containers/cutover.sh validate        # ACPserver image on the CLONE (ACPstress, :5070) first
#   bash ops/containers/cutover.sh ACPserver       # only after 'validate' passed
#   bash ops/containers/cutover.sh back <service>  # return one service to how it ran before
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
  podman container exists "acp-$name" && [ "$(podman inspect -f '{{.State.Running}}' "acp-$name")" = true ] || return 1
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

node_cutover() {  # node_cutover <pm2 name> <url> <seconds> <bare start command...>
  local name=$1 url=$2 secs=$3; shift 3
  pm2 delete "$name" >/dev/null 2>&1 || true
  pm2 startOrReload "$ECO" --only "$name" >/dev/null
  if http_ok "$url" "$secs" && running_for "$name" 15; then echo "[$name] OK - container under PM2"
  else
    echo "[$name] FAILED - back to bare PM2"; pm2 logs "$name" --lines 40 --nostream || true
    pm2 delete "$name" >/dev/null 2>&1 || true; podman rm -f "acp-$name" >/dev/null 2>&1 || true
    "$@"; return 1
  fi
}

bare_server() { (cd "$REPO/server" && pm2 start app.js --name ACPserver --max-memory-restart 1G --kill-timeout 3000); }
bare_client() { (cd "$REPO/server" && pm2 start serverClient.js --name ACPclient); }

case "${1:-}" in
  rust)      for s in "${RUST[@]}"; do rust_cutover "$s" || echo "[$s] left on systemd"; done ;;
  rust-*)    rust_cutover "$1" ;;
  ACPclient) node_cutover ACPclient http://127.0.0.1:3030/ 60 bare_client ;;
  validate)  pm2 stop ACPstress >/dev/null 2>&1 || true
             pm2 startOrReload "$ECO" --only ACPstress-ctr >/dev/null
             if http_ok http://127.0.0.1:5070/ 240 && running_for ACPstress-ctr 30; then
               for u in /api/faculty /api/roles /api/photo-portal/health; do
                 printf '  %-28s %s\n' "$u" "$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:5070$u")"; done
               echo "[validate] ACPserver image boots and serves on the clone. Next: cutover.sh ACPserver"
             else echo "[validate] FAILED - do NOT cut over ACPserver"; pm2 logs ACPstress-ctr --lines 60 --nostream || true; fi
             pm2 stop ACPstress-ctr >/dev/null ;;
  ACPserver) node_cutover ACPserver http://127.0.0.1:5050/ 240 bare_server ;;
  back)      s=${2:?service}; pm2 delete "$s" >/dev/null 2>&1 || true; podman rm -f "acp-$s" >/dev/null 2>&1 || true
             case "$s" in ACPserver) bare_server ;; ACPclient) bare_client ;;
               *) sudo systemctl enable -q --now "$s" ;; esac; echo "[$s] back to its previous runner" ;;
  *) sed -n '2,10p' "$0"; exit 2 ;;
esac
pm2 save --force >/dev/null
