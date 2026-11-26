#!/usr/bin/env bash
# Return the live checkout to the state saved by deploy-live.sh.
#   ops/deploy/rollback-live.sh ~/acp-deploy/backups/<stamp>
set -euo pipefail
BK=${1:?backup dir from deploy-live.sh}
REPO=${ACP_REPO:-/opt/View/AcademicPlanning}
cd "$REPO"
PREV_BRANCH=$(cat "$BK/prev-branch")
git checkout -q "$PREV_BRANCH" 2>/dev/null || git checkout -q "$(cat "$BK/prev-commit")"
git reset -q --hard "$(cat "$BK/prev-commit")" 2>/dev/null || true
rm -rf Code/dist && mkdir -p Code && tar -C Code -xzf "$BK/dist.tgz"
if [ -d "$BK/node_modules.prev" ]; then
  rm -rf server/node_modules && mv "$BK/node_modules.prev" server/node_modules
fi
pm2 restart ACPserver --update-env >/dev/null
pm2 restart ACPclient --update-env >/dev/null
echo "rolled back to $(git rev-parse --short HEAD); ACPserver needs ~1 min to listen"
