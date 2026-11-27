#!/usr/bin/env bash
# Runs one AcademicPlanning service as a rootless podman container in the FOREGROUND, so PM2 supervises it:
#   pm2 start/stop/restart/logs <name>   ==  container start/stop/restart/logs
#   podman ps / podman stats / podman top acp-<name>   show the same container
# Usage (PM2 calls this; you can also run it by hand to debug):  bash ops/containers/run.sh <service>
#
# Same host paths, same ports (host network), same .env files, same user (uid 1000) as the bare-metal
# processes, so moving a service into a container changes isolation, not behaviour.
set -euo pipefail
SVC=${1:?service name}
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=${ACP_REPO:-$(cd "$HERE/../.." && pwd)}
RUNDIR="${XDG_RUNTIME_DIR:-/tmp}/acp-containers"; mkdir -p "$RUNDIR"; chmod 700 "$RUNDIR"

MEM=256m; PIDS=256; READONLY_MOUNT=ro; EXTRA=(); ROLE_ENV=()
LAUNCHER="$REPO/ops/containers/cluster-launcher.cjs"   # PM2 cluster mode cannot supervise a container: see that file
# Paths the server hard-codes outside the checkout (StudentController's multer, pdfController, Footer). The root
# filesystem is read-only, so without the mount the app dies at load with EROFS (mkdir /opt/View/...).
hardcoded_paths() {
  # /usr/share/fonts: the certificate/PDF cache reads msttcorefonts/Times_New_Roman.ttf at startup (not in the image).
  for p in /opt/View/StudentTrackingSystem/server/Photos:rw /opt/View/FlameHealth-Suite/keys/public.pem:ro /usr/share/fonts:ro; do
    [ -e "${p%:*}" ] && EXTRA+=(-v "${p%:*}:$p") || true
  done
}
# The clone lives in $HOME/acp-stress but the code addresses the PDF templates and output folder by their LIVE
# absolute path (resourceCache, certificatesWorker). Give it the live templates read-only and its own output dir.
stress_live_paths() {
  local L=/opt/View/AcademicPlanning/server
  mkdir -p "$HOME/acp-stress/generated_pdfs"
  EXTRA+=(-v "$L/controllers:$L/controllers:ro" -v "$HOME/acp-stress/generated_pdfs:$L/generated_pdfs:rw")
}
# Topology (ecosystem.config.js, docs/architecture/2026-11-26-adr-*.md): api cluster x3, realtime, worker, audit service.
case "$SVC" in
  ACPserver)  IMAGE=localhost/acp-node:1; WORKDIR=$REPO/server; CMD=(node "$LAUNCHER" app.js)   # = pm2 cluster x ACP_API_INSTANCES
              ENVFILE=""; MEM=3600m; PIDS=1024; READONLY_MOUNT=rw               # writes uploads/certificates
              ROLE_ENV=(-e ACP_ROLE=api -e LOG_PRETTY=false -e ACP_API_INSTANCES="${ACP_API_INSTANCES:-3}"
                        -e MAX_WORKER_RSS_MB=1200 -e NODE_OPTIONS=--max-old-space-size=1024)
              # Paths hard-coded in the server outside the checkout (StudentController, pdfController, Footer).
              hardcoded_paths ;;
  ACPrealtime) IMAGE=localhost/acp-node:1; WORKDIR=$REPO/server; CMD=(node realtime.js)       # Socket.IO + Yjs + audit locks
              ENVFILE=""; MEM=768m; ROLE_ENV=(-e LOG_PRETTY=false -e NODE_OPTIONS=--max-old-space-size=512) ;;
  ACPworker)  IMAGE=localhost/acp-node:1; WORKDIR=$REPO/server; CMD=(node app.js)             # crons, BullMQ, schema sync
              ENVFILE=""; MEM=1800m; PIDS=512; READONLY_MOUNT=rw
              ROLE_ENV=(-e ACP_ROLE=worker -e LOG_PRETTY=false -e NODE_OPTIONS=--max-old-space-size=1536)
              hardcoded_paths ;;
  ACPclient)  IMAGE=localhost/acp-node:1; WORKDIR=$REPO/server; CMD=(node serverClient.js)
              ENVFILE=""; MEM=192m ;;
  # The clone, same topology as live (ports/Redis/keys come from its .env: PORT 5070, REALTIME_PORT 5071, Redis 6390).
  ACPstress)  IMAGE=localhost/acp-node:1; REPO=$HOME/acp-stress/app; WORKDIR=$REPO/server   # clone has no ops/: mount ours
              LAUNCHER=$HERE/cluster-launcher.cjs; CMD=(node "$LAUNCHER" app.js)
              ENVFILE=""; MEM=3600m; PIDS=1024; READONLY_MOUNT=rw
              ROLE_ENV=(-e NODE_ENV=production -e ACP_ROLE=api -e LOG_PRETTY=false -e ACP_API_INSTANCES=3
                        -e MAX_WORKER_RSS_MB=1200 -e NODE_OPTIONS=--max-old-space-size=1024)
              EXTRA+=(-v "$HERE:$HERE:ro"); hardcoded_paths; stress_live_paths ;;
  ACPstress-realtime) IMAGE=localhost/acp-node:1; REPO=$HOME/acp-stress/app; WORKDIR=$REPO/server; CMD=(node realtime.js)
              ENVFILE=""; MEM=768m; ROLE_ENV=(-e NODE_ENV=production -e LOG_PRETTY=false -e NODE_OPTIONS=--max-old-space-size=512) ;;
  ACPstress-worker) IMAGE=localhost/acp-node:1; REPO=$HOME/acp-stress/app; WORKDIR=$REPO/server; CMD=(node app.js)
              ENVFILE=""; MEM=1800m; READONLY_MOUNT=rw
              ROLE_ENV=(-e NODE_ENV=production -e ACP_ROLE=worker -e LOG_PRETTY=false -e NODE_OPTIONS=--max-old-space-size=1536)
              hardcoded_paths; stress_live_paths ;;
  rust-comm-service|rust-electives-service|rust-planning-service|rust-photo-service|rust-sports-attendance-service|rust-audit-service|rust-program-change-service)
              IMAGE=localhost/acp-rust:1; WORKDIR=$REPO/$SVC; CMD=("$WORKDIR/target/release/$SVC"); ENVFILE=$WORKDIR/.env ;;
  rust-masterclass-service|rust-masterclass-drive-worker)
              IMAGE=localhost/acp-rust:1; WORKDIR=$REPO/rust-masterclass-service
              CMD=("$WORKDIR/target/release/$SVC"); ENVFILE=$WORKDIR/.env ;;
  *) echo "unknown service: $SVC" >&2; exit 2 ;;
esac

# Rust services: systemd EnvironmentFile semantics -> podman env-file; mount any absolute path it names
# (e.g. PHOTO_DIR) at the same location.
if [ -n "$ENVFILE" ]; then
  CONVERTED="$RUNDIR/$SVC.env"
  while IFS= read -r p; do
    [ -e "$p" ] || continue
    if [ -d "$p" ]; then EXTRA+=(-v "$p:$p:rw"); else EXTRA+=(-v "$p:$p:ro"); fi
  done < <(node "$HERE/envfile.cjs" "$ENVFILE" "$CONVERTED")
  EXTRA+=(--env-file "$CONVERTED")
  MOUNT=(-v "$WORKDIR:$WORKDIR:rw")
else
  # Node services: the whole checkout at its own path (code, node_modules, audit-engine-native, Code/dist),
  # plus any absolute path server/.env names (dotenv reads the file itself inside the container).
  MOUNT=(-v "$REPO:$REPO:$READONLY_MOUNT")
  if [ -f "$WORKDIR/.env" ]; then
    while IFS= read -r p; do
      case "$p" in "$REPO"/*) continue ;; esac
      [ -e "$p" ] || continue
      if [ -d "$p" ]; then EXTRA+=(-v "$p:$p:rw"); else EXTRA+=(-v "$p:$p:ro"); fi
    done < <(node "$HERE/envfile.cjs" "$WORKDIR/.env" /dev/null)
  fi
fi

# Memory/pid limits need the cgroup controllers delegated to the user (install-baseline.sh does that).
LIMITS=()
CG="/sys/fs/cgroup/user.slice/user-$(id -u).slice/user@$(id -u).service/cgroup.controllers"
if [ -r "$CG" ] && grep -qw memory "$CG"; then LIMITS=(--memory "$MEM" --memory-swap "$MEM" --pids-limit "$PIDS")
else echo "[run.sh] cgroup memory controller not delegated; starting $SVC without memory limit" >&2; fi

exec podman run --rm --replace --name "acp-$SVC" \
  --network host --userns keep-id --user "$(id -u):$(id -g)" \
  --read-only --tmpfs /tmp:rw,nosuid,nodev,size=256m \
  --cap-drop all --security-opt no-new-privileges \
  --ulimit nofile=65536:65536 \
  --log-driver k8s-file --log-opt max-size=5mb \
  -v /etc/localtime:/etc/localtime:ro -v /etc/timezone:/etc/timezone:ro \
  "${MOUNT[@]}" "${EXTRA[@]}" "${ROLE_ENV[@]}" "${LIMITS[@]}" \
  -w "$WORKDIR" "$IMAGE" "${CMD[@]}"
