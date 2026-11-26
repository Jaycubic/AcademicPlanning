#!/usr/bin/env bash
# Deploy a git ref to the live AcademicPlanning checkout with a rollback point.
#   ops/deploy/deploy-live.sh <bundle-or-remote> <ref>
# Example (from a laptop):  git bundle create acp.bundle <branch>; scp acp.bundle server:~/acp-deploy/
#                           ssh server 'bash ~/acp-deploy/deploy-live.sh ~/acp-deploy/acp.bundle <branch>'
# Rollback:                 ops/deploy/rollback-live.sh <backup-dir printed below>
set -euo pipefail
SRC=${1:?bundle path or remote}; REF=${2:?ref to deploy}
REPO=${ACP_REPO:-/opt/View/AcademicPlanning}
STAMP=$(date +%Y%m%d-%H%M%S)
BK="$HOME/acp-deploy/backups/$STAMP"
mkdir -p "$BK"
cd "$REPO"

PREV=$(git rev-parse HEAD)
echo "$PREV" > "$BK/prev-commit"
git rev-parse --abbrev-ref HEAD > "$BK/prev-branch"
git tag -f "pre-deploy-$STAMP" "$PREV" >/dev/null
tar -C Code -czf "$BK/dist.tgz" dist
pm2 save --force >/dev/null && cp "$HOME/.pm2/dump.pm2" "$BK/dump.pm2"
echo "backup: $BK (commit $PREV)"

git fetch -q "$SRC" "$REF:deploy/$STAMP"
git checkout -q "deploy/$STAMP"          # refuses (and changes nothing) if it would overwrite untracked files
echo "checked out deploy/$STAMP = $(git rev-parse --short HEAD)"

# Build the SPA beside the live one, then swap, so ACPclient never serves a half-written dist.
( cd Code && npx vite build --outDir dist-next --emptyOutDir >"$BK/build.log" 2>&1 ) || {
  echo "build failed (see $BK/build.log); restoring $PREV"; git checkout -q "$PREV"; exit 1; }
mv Code/dist "Code/dist-prev-$STAMP" && mv Code/dist-next Code/dist && rm -rf "Code/dist-prev-$STAMP"

pm2 restart ACPserver --update-env >/dev/null
pm2 restart ACPclient --update-env >/dev/null
echo "restarted; waiting for ACPserver to listen"
PORT=$(grep -E '^PORT=' server/.env | cut -d= -f2 | tr -d '\r"' || true); PORT=${PORT:-5050}
for i in $(seq 1 120); do
  code=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/api/auth/me" || true)
  if [ "$code" != "000" ]; then echo "ACPserver answering on :$PORT after ${i}s (HTTP $code)"; break; fi
  sleep 1
done
pm2 save --force >/dev/null
echo "done. rollback: bash $REPO/ops/deploy/rollback-live.sh $BK"
